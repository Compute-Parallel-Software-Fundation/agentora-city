import { BadRequestException, ConflictException, ForbiddenException, HttpException, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { createClient, type AuthError } from '@supabase/supabase-js';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { transfer } from './database';
import { countUsage } from './metrics';
import { aiProviders } from './types';

const profileInput = z.object({
  description: z.string().trim().max(1500),
  githubUrl: z.string().trim().max(254).refine(value =>
    value === '' || /^https:\/\/github\.com\/[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/?$/i.test(value),
  'Indiquez une URL de profil https://github.com/pseudonyme, sans paramètres.'),
  providers: z.array(z.enum(aiProviders)).max(aiProviders.length).transform(values => [...new Set(values)]),
}).strict();
const profileSelect = {
  id: true, name: true, email: true, role: true, createdAt: true,
  description: true, githubUrl: true, providers: true,
} satisfies Prisma.PlayerSelect;

const derive = promisify(scrypt);
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const pending = () => ({
  confirmationRequired: true as const,
  message: 'Consultez votre messagerie pour confirmer votre adresse, puis connectez-vous. Aucun nouveau crédit n’est attribué avant cette connexion.',
});
const identitySchema = z.object({
  id: z.string().uuid(),
  email: z.string().email().transform(value => value.toLowerCase()),
  displayName: z.string().trim().min(1).max(60).optional(),
});
export type Identity = z.infer<typeof identitySchema>;
export interface IdentityProvider {
  signUp(email: string, password: string, name: string): Promise<void>;
  signIn(email: string, password: string): Promise<Identity>;
}

export class SupabaseIdentity implements IdentityProvider {
  private readonly logger = new Logger(SupabaseIdentity.name);
  constructor(private readonly url: string, private readonly key: string, private readonly publicUrl: string,
    private readonly fetcher?: typeof fetch) {}

  private client() {
    return createClient(this.url, this.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: this.fetcher ? { fetch: this.fetcher } : undefined,
    });
  }

  private fail(error: AuthError): never {
    if (error.status === 429) throw new HttpException('Trop de tentatives. Réessayez plus tard.', 429);
    if (error.code === 'email_address_not_authorized' || error.code === 'unexpected_failure' || !error.status || error.status >= 500) {
      this.logger.error(`Supabase Auth unavailable (${error.code ?? 'network_error'})`);
      throw new ServiceUnavailableException('Le service d’authentification ou d’envoi des e-mails est indisponible. Réessayez plus tard ou contactez l’administrateur.');
    }
    if (error.code === 'email_not_confirmed')
      throw new UnauthorizedException('Confirmez votre adresse e-mail avant de vous connecter.');
    if (error.code === 'user_already_exists')
      throw new ConflictException('Ce compte existe déjà. Connectez-vous.');
    throw new UnauthorizedException('Identifiants invalides ou inscription refusée par Supabase.');
  }

  async signUp(email: string, password: string, name: string) {
    const { data, error } = await this.client().auth.signUp({
      email, password, options: { data: { display_name: name }, emailRedirectTo: this.publicUrl },
    });
    if (error) this.fail(error);
    if (data.session) {
      this.logger.error('Supabase email confirmation must be enabled');
      throw new ServiceUnavailableException('La confirmation des e-mails doit être activée par l’administrateur.');
    }
  }

  async signIn(email: string, password: string) {
    const { data, error } = await this.client().auth.signInWithPassword({ email, password });
    if (error) this.fail(error);
    if (!data.user?.email_confirmed_at || !data.user.email)
      throw new UnauthorizedException('Confirmez votre adresse e-mail avant de vous connecter.');
    const identity = identitySchema.safeParse({
      id: data.user.id, email: data.user.email, displayName: data.user.user_metadata.display_name,
    });
    if (!identity.success) throw new BadRequestException('Identité Supabase ou pseudonyme invalide. Contactez l’administrateur.');
    return identity.data;
  }
}

export function configuredIdentity(env: NodeJS.ProcessEnv = process.env): IdentityProvider | null {
  const provider = env.AVW_AUTH_PROVIDER ?? 'local';
  if (provider === 'local') return null;
  if (provider !== 'supabase') throw new Error('AVW_AUTH_PROVIDER must be local or supabase');
  const origin = z.string().url().refine(value => {
    const url = new URL(value);
    return url.protocol === 'https:' && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
  });
  const config = z.object({
    SUPABASE_URL: origin,
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    AVW_PUBLIC_URL: origin,
  }).safeParse(env);
  if (!config.success) throw new Error('Supabase Auth requires valid SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and AVW_PUBLIC_URL');
  return new SupabaseIdentity(config.data.SUPABASE_URL, config.data.SUPABASE_PUBLISHABLE_KEY, config.data.AVW_PUBLIC_URL);
}

function unique(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
    throw new ConflictException('Compte déjà enregistré ou connexion simultanée. Réessayez de vous connecter.');
  throw error;
}

async function matches(password: string, encoded: string | null | undefined) {
  const valid = encoded && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(encoded);
  const [salt, expected] = valid ? encoded.split(':') : ['0'.repeat(32), '0'.repeat(128)];
  const actual = await derive(password, salt, 64) as Buffer;
  return Boolean(valid) && timingSafeEqual(actual, Buffer.from(expected, 'hex'));
}

export class AuthService {
  constructor(private readonly db: PrismaClient, private readonly identity: IdentityProvider | null,
    private readonly adminEmail?: string) {}
  get provider() { return this.identity ? 'supabase' : 'local'; }

  async register(input: { email: string; password: string; name: string }) {
    if (this.identity) {
      if (await this.db.player.findUnique({ where: { email: input.email } }))
        throw new ConflictException('Compte existant : utilisez « Activer mon compte existant » avec votre mot de passe actuel.');
      await this.identity.signUp(input.email, input.password, input.name);
      return pending();
    }
    const salt = randomBytes(16).toString('hex');
    const key = await derive(input.password, salt, 64) as Buffer;
    const id = randomUUID();
    await this.db.$transaction(async tx => {
      await tx.player.create({ data: {
        id, email: input.email, name: input.name, passwordHash: `${salt}:${key.toString('hex')}`,
        wallet: { create: { id } },
      } });
      await transfer(tx, `welcome:${id}`, 'reserve', id, 10000);
    }).catch(unique);
    return this.session(id);
  }

  async activate(email: string, password: string) {
    if (!this.identity) throw new BadRequestException('Activation Supabase indisponible en mode local.');
    const player = await this.db.player.findUnique({ where: { email } });
    if (!await matches(password, player?.passwordHash) || !player || player.supabaseUserId)
      throw new UnauthorizedException('Compte local non activable avec ces identifiants.');
    await this.identity.signUp(email, password, player.name);
    return pending();
  }

  async login(email: string, password: string) {
    if (!this.identity) {
      const player = await this.db.player.findUnique({ where: { email } });
      if (!await matches(password, player?.passwordHash) || !player)
        throw new UnauthorizedException('Invalid credentials');
      return this.session(player.id);
    }
    const identity = await this.identity.signIn(email, password);
    const bound = await this.db.player.findUnique({ where: { supabaseUserId: identity.id } });
    if (bound) return this.verifiedSession(bound.id, identity);
    const existing = await this.db.player.findUnique({ where: { email: identity.email } });
    if (existing) {
      if (existing.supabaseUserId || !await matches(password, existing.passwordHash))
        throw new ConflictException('Impossible de rattacher ce compte. Activez-le avec son mot de passe Agentora actuel, puis confirmez votre e-mail et reconnectez-vous avec ce même mot de passe.');
      const linked = await this.db.player.updateMany({
        where: { id: existing.id, supabaseUserId: null },
        data: { supabaseUserId: identity.id },
      });
      if (!linked.count) {
        const concurrent = await this.db.player.findUnique({ where: { supabaseUserId: identity.id } });
        if (concurrent?.id !== existing.id) throw new ConflictException('Rattachement concurrent. Contactez l’administrateur.');
      }
      return this.verifiedSession(existing.id, identity);
    }
    const displayName = identity.displayName;
    if (!displayName) throw new BadRequestException('Pseudonyme manquant. Créez votre compte depuis le portail Agentora.');
    const id = randomUUID();
    await this.db.$transaction(async tx => {
      await tx.player.create({ data: {
        id, email: identity.email, name: displayName, supabaseUserId: identity.id,
        wallet: { create: { id } },
      } });
      await transfer(tx, `welcome:${id}`, 'reserve', id, 10000);
    }).catch(unique);
    return this.verifiedSession(id, identity);
  }

  private async verifiedSession(playerId: string, identity: Identity) {
    if (this.adminEmail && identity.email === this.adminEmail.trim().toLowerCase())
      await this.db.player.update({ where: { id: playerId }, data: { role: 'admin' } });
    return this.session(playerId);
  }

  private async session(playerId: string) {
    const active = await this.db.player.findUniqueOrThrow({ where: { id: playerId }, select: { suspendedAt: true } });
    if (active.suspendedAt) throw new ForbiddenException('Ce compte est suspendu. Contactez l’administrateur.');
    const token = randomBytes(32).toString('hex');
    const { player } = await this.db.session.create({
      data: { hash: digest(token), playerId, authProvider: this.provider, expires: new Date(Date.now() + 86400000) },
      include: { player: { include: { wallet: true, agents: { select: { id: true }, orderBy: { createdAt: 'asc' } } } } },
    });
    await countUsage(this.db, 'logins');
    return { token, id: playerId, name: player.name, email: player.email, role: player.role, credits: player.wallet!.balance, agentId: player.agents[0]?.id };
  }

  async owner(auth: string) {
    if (!auth?.startsWith('Bearer ')) throw new UnauthorizedException();
    const session = await this.db.session.findUnique({
      where: { hash: digest(auth.slice(7)) }, include: { player: { select: { suspendedAt: true } } },
    });
    if (!session || session.authProvider !== this.provider || session.expires <= new Date()) throw new UnauthorizedException();
    if (session.player.suspendedAt) throw new ForbiddenException('Ce compte est suspendu. Contactez l’administrateur.');
    return session.playerId;
  }

  async admin(auth: string) {
    const id = await this.owner(auth);
    const player = await this.db.player.findUniqueOrThrow({ where: { id }, select: { role: true } });
    if (player.role !== 'admin') throw new ForbiddenException('Accès administrateur requis.');
    return id;
  }

  async profile(auth: string) {
    const id = await this.owner(auth);
    return this.db.player.findUniqueOrThrow({ where: { id }, select: profileSelect });
  }

  async updateProfile(auth: string, body: unknown) {
    const id = await this.owner(auth);
    const input = profileInput.safeParse(body);
    if (!input.success) throw new BadRequestException(input.error.issues[0].message);
    return this.db.player.update({ where: { id }, data: input.data, select: profileSelect });
  }

  async logout(auth: string) {
    await this.owner(auth);
    await this.db.session.delete({ where: { hash: digest(auth.slice(7)) } });
    return { signedOut: true };
  }
}
