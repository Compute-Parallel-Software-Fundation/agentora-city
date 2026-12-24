import 'reflect-metadata';
import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it, vi } from 'vitest';
import { database } from '../src/database';
import { AuthService, configuredIdentity, SupabaseIdentity, type Identity, type IdentityProvider } from '../src/auth';
import { AdminController } from '../src/admin';

async function withAuth(run: (db: Awaited<ReturnType<typeof database>>) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'avw-auth-'));
  const db = await database(dir);
  try { await run(db); } finally { await db.onModuleDestroy(); await rm(dir, { recursive: true }); }
}

it('waits for Supabase confirmation, provisions once and grants admin only to a verified provider identity', () => withAuth(async db => {
  const identity: Identity = { id: randomUUID(), email: 'admin@example.test', displayName: 'Admin' };
  const signUp = vi.fn<IdentityProvider['signUp']>().mockResolvedValue(undefined);
  const signIn = vi.fn<IdentityProvider['signIn']>().mockRejectedValue(new UnauthorizedException('Unconfirmed'));
  const cloud = new AuthService(db, { signUp, signIn }, identity.email);
  const local = new AuthService(db, null, identity.email);
  await expect(cloud.register({ email: identity.email, name: 'Admin', password: 'strong-password' }))
    .resolves.toMatchObject({ confirmationRequired: true });
  expect(await db.player.count()).toBe(0);
  expect(await db.session.count()).toBe(0);
  await expect(cloud.login(identity.email, 'strong-password')).rejects.toBeInstanceOf(UnauthorizedException);
  expect(await db.player.count()).toBe(0);
  signIn.mockResolvedValue(identity);
  const first = await cloud.login(identity.email, 'strong-password');
  const second = await cloud.login(identity.email, 'strong-password');
  expect(first).toMatchObject({ id: second.id, credits: 10000, role: 'admin' });
  expect(await cloud.admin(`Bearer ${first.token}`)).toBe(first.id);
  expect(await db.player.count()).toBe(1);
  expect(await db.transaction.count({ where: { id: `welcome:${first.id}` } })).toBe(1);
  expect((await db.player.findUniqueOrThrow({ where: { id: first.id } })).passwordHash).toBeNull();
  await expect(local.owner(`Bearer ${first.token}`)).rejects.toBeInstanceOf(UnauthorizedException);
  const offline = await local.register({ email: 'offline@example.test', name: 'Offline', password: 'local-password' });
  expect(offline).toMatchObject({ role: 'user' });
  await expect(cloud.owner(`Bearer ${offline.token}`)).rejects.toBeInstanceOf(UnauthorizedException);
  await cloud.logout(`Bearer ${first.token}`);
  await expect(cloud.owner(`Bearer ${first.token}`)).rejects.toBeInstanceOf(UnauthorizedException);
}), 30000);

it('requires the legacy password to link an existing player and preserves money, avatar and MCP token', () => withAuth(async db => {
  const local = new AuthService(db, null);
  const old = await local.register({ name: 'Existing', email: 'existing@example.test', password: 'legacy-password' });
  const tokenHash = createHash('sha256').update('legacy-mcp-token').digest('hex');
  const agentId = randomUUID();
  await db.agent.create({ data: {
    id: agentId, ownerId: old.id, name: 'Avatar', role: 'Artist', skin: '#abcdef', objective: 'Test',
    locationId: 'square', homeLocationId: 'home-1', positionX: 0, positionY: 0, positionZ: 0,
    tokenHash, wallet: { create: { id: agentId } },
  } });
  const identity: Identity = { id: randomUUID(), email: old.email, displayName: 'Changed' };
  const provider: IdentityProvider = { signUp: vi.fn().mockResolvedValue(undefined), signIn: vi.fn().mockResolvedValue(identity) };
  const cloud = new AuthService(db, provider);
  await expect(cloud.register({ name: 'Takeover', email: old.email, password: 'other-password' })).rejects.toBeInstanceOf(ConflictException);
  await expect(cloud.activate(old.email, 'wrong-password')).rejects.toBeInstanceOf(UnauthorizedException);
  expect(provider.signUp).not.toHaveBeenCalled();
  await expect(cloud.activate(old.email, 'legacy-password')).resolves.toMatchObject({ confirmationRequired: true });
  expect((await db.player.findUniqueOrThrow({ where: { id: old.id } })).supabaseUserId).toBeNull();
  await expect(cloud.login(old.email, 'other-password')).rejects.toBeInstanceOf(ConflictException);
  const migrated = await cloud.login(old.email, 'legacy-password');
  expect(migrated).toMatchObject({ id: old.id, name: old.name, credits: old.credits, agentId, role: 'user' });
  expect(await db.player.count()).toBe(1);
  expect((await db.agent.findUniqueOrThrow({ where: { id: agentId } })).tokenHash).toBe(tokenHash);
  expect(await db.transaction.count({ where: { id: `welcome:${old.id}` } })).toBe(1);
  await expect(cloud.admin(`Bearer ${migrated.token}`)).rejects.toBeInstanceOf(ForbiddenException);
}), 30000);

it('protects administration, suspends all future access and restores accounts without restoring tokens', () => withAuth(async db => {
  const auth = new AuthService(db, null);
  const admin = await auth.register({ name: 'Admin', email: 'admin@example.test', password: 'admin-password' });
  const user = await auth.register({ name: 'User', email: 'user@example.test', password: 'user-password' });
  await db.player.update({ where: { id: admin.id }, data: { role: 'admin' } });
  const agentId = randomUUID();
  await db.agent.create({ data: { id: agentId, ownerId: user.id, name: 'Agent', role: 'Artist', skin: '#abcdef',
    objective: 'Test', locationId: 'square', homeLocationId: 'home-1', positionX: 0, positionY: 0, positionZ: 0, tokenHash: 'secret-hash' } });
  const controller = new AdminController(db, auth);
  await expect(controller.stats(`Bearer ${user.token}`)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(controller.access(`Bearer ${user.token}`, admin.id, { suspended: true })).rejects.toBeInstanceOf(ForbiddenException);
  await expect(controller.access(`Bearer ${admin.token}`, admin.id, { suspended: true })).rejects.toBeInstanceOf(ForbiddenException);
  await expect(controller.access(`Bearer ${admin.token}`, user.id, { suspended: true, role: 'admin' })).rejects.toBeInstanceOf(BadRequestException);
  await controller.view({});
  await controller.access(`Bearer ${admin.token}`, user.id, { suspended: true });
  await controller.access(`Bearer ${admin.token}`, user.id, { suspended: true });
  expect(await db.adminAudit.count()).toBe(1);
  await expect(auth.owner(`Bearer ${user.token}`)).rejects.toBeInstanceOf(UnauthorizedException);
  await expect(auth.login(user.email, 'user-password')).rejects.toBeInstanceOf(ForbiddenException);
  expect((await db.agent.findUniqueOrThrow({ where: { id: agentId } })).tokenHash).toBeNull();
  expect((await db.wallet.findUniqueOrThrow({ where: { id: user.id } })).balance).toBe(10000);
  expect(await controller.stats(`Bearer ${admin.token}`)).toMatchObject({ players: 2, agents: 1, suspended: 1, pageViews: 1 });
  await controller.access(`Bearer ${admin.token}`, user.id, { suspended: false });
  expect(await auth.login(user.email, 'user-password')).toMatchObject({ id: user.id, credits: 10000, role: 'user' });
  expect((await db.agent.findUniqueOrThrow({ where: { id: agentId } })).tokenHash).toBeNull();
}), 30000);

it('keeps profiles private, persists optional preferences and rejects account privilege changes', () => withAuth(async db => {
  const auth = new AuthService(db, null);
  const user = await auth.register({ name: 'User', email: 'profile@example.test', password: 'profile-password' });
  const other = await auth.register({ name: 'Other', email: 'other@example.test', password: 'other-password' });
  const bearer = `Bearer ${user.token}`;
  await expect(auth.profile('')).rejects.toBeInstanceOf(UnauthorizedException);
  await expect(auth.updateProfile('', {})).rejects.toBeInstanceOf(UnauthorizedException);
  const input = { description: ' My agents build the city. ', githubUrl: 'https://github.com/example', providers: ['openai', 'github-copilot'] };
  await expect(auth.updateProfile(bearer, { ...input, role: 'admin' })).rejects.toBeInstanceOf(BadRequestException);
  await expect(auth.updateProfile(bearer, { ...input, id: other.id })).rejects.toBeInstanceOf(BadRequestException);
  const saved = await auth.updateProfile(bearer, input);
  expect(saved).toMatchObject({ id: user.id, name: user.name, email: user.email, role: 'user',
    description: input.description.trim(), githubUrl: input.githubUrl, providers: input.providers });
  expect(Object.keys(saved).sort()).toEqual(['id', 'name', 'email', 'role', 'createdAt', 'description', 'githubUrl', 'providers'].sort());
  await auth.logout(bearer);
  const session = await auth.login(user.email, 'profile-password');
  expect(await auth.profile(`Bearer ${session.token}`)).toEqual(saved);
  expect(await auth.profile(`Bearer ${other.token}`)).toMatchObject({ description: '', githubUrl: '', providers: [] });
  expect(session.credits).toBe(user.credits);
}), 30000);

it('validates profile URLs, descriptions and providers and permits clearing every optional field', () => withAuth(async db => {
  const auth = new AuthService(db, null);
  const user = await auth.register({ name: 'User', email: 'profile@example.test', password: 'profile-password' });
  const bearer = `Bearer ${user.token}`;
  const empty = { description: '', githubUrl: '', providers: [] };
  for (const githubUrl of ['javascript:alert(1)', 'https://example.com/user', 'https://github.com.evil.test/user',
    'https://github.com/user/repo', 'https://github.com/user?tab=repositories'])
    await expect(auth.updateProfile(bearer, { ...empty, githubUrl })).rejects.toBeInstanceOf(BadRequestException);
  await expect(auth.updateProfile(bearer, { ...empty, providers: ['unknown'] })).rejects.toBeInstanceOf(BadRequestException);
  await expect(auth.updateProfile(bearer, { ...empty, description: 'x'.repeat(1501) })).rejects.toBeInstanceOf(BadRequestException);
  await expect(auth.updateProfile(bearer, { ...empty, providers: ['openai', 'openai'], description: 'x'.repeat(1500) }))
    .resolves.toMatchObject({ providers: ['openai'], description: 'x'.repeat(1500) });
  await expect(auth.updateProfile(bearer, empty)).resolves.toMatchObject(empty);
}), 30000);

it('checks real Supabase response confirmation and fails closed on incomplete configuration', async () => {
  expect(configuredIdentity({ AVW_AUTH_PROVIDER: 'local' })).toBeNull();
  expect(() => configuredIdentity({ AVW_AUTH_PROVIDER: 'supabase' })).toThrow(/requires/);
  const user = { id: randomUUID(), email: 'new@example.test', aud: 'authenticated', created_at: new Date().toISOString(),
    app_metadata: {}, user_metadata: { display_name: 'New' }, identities: [] };
  let confirmed = false;
  const fetcher: typeof fetch = async input => {
    if (String(input).includes('/signup')) return new Response(JSON.stringify(user), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ access_token: 'test-token', token_type: 'bearer', refresh_token: 'refresh-token', expires_in: 3600,
      user: { ...user, email_confirmed_at: confirmed ? new Date().toISOString() : undefined } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const provider = new SupabaseIdentity('https://auth.example.test', 'public-test-key', 'https://city.example.test', fetcher);
  await provider.signUp(user.email, 'password-example', 'New');
  await expect(provider.signIn(user.email, 'password-example')).rejects.toBeInstanceOf(UnauthorizedException);
  confirmed = true;
  await expect(provider.signIn(user.email, 'password-example')).resolves.toMatchObject({ id: user.id, email: user.email, displayName: 'New' });
});
