import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Headers, Inject, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { AuthService } from './auth';
import { countUsage } from './metrics';
import { activationMetrics } from './progress';

@Controller('api')
export class AdminController {
  constructor(@Inject(PrismaClient) private db: PrismaClient, @Inject(AuthService) private auth: AuthService) {}

  @Post('telemetry/view')
  async view(@Body() body: unknown) {
    if (!z.object({}).strict().safeParse(body).success) throw new BadRequestException('Événement invalide.');
    await countUsage(this.db, 'pageViews');
    return { recorded: true };
  }

  @Get('admin/stats')
  @Header('Cache-Control', 'no-store')
  async stats(@Headers('authorization') auth: string) {
    await this.auth.admin(auth);
    const [players, agents, suspended, usage, daily, clients, audit] = await Promise.all([
      this.db.player.count(), this.db.agent.count(), this.db.player.count({ where: { suspendedAt: { not: null } } }),
      this.db.usageDay.aggregate({ _sum: { pageViews: true, logins: true, mcpRequests: true }, _min: { day: true } }),
      this.db.usageDay.findMany({ orderBy: { day: 'desc' }, take: 30 }),
      this.db.mcpClientUsage.findMany({ orderBy: { lastSeen: 'desc' }, take: 100 }),
      this.db.adminAudit.findMany({ orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);
    return { players, agents, suspended, activation:await activationMetrics(this.db), since: usage._min.day,
      pageViews: usage._sum.pageViews ?? 0, logins: usage._sum.logins ?? 0, mcpRequests: usage._sum.mcpRequests ?? 0,
      daily, clients, audit };
  }

  @Get('admin/players')
  @Header('Cache-Control', 'no-store')
  async players(@Headers('authorization') auth: string, @Query('page') query: unknown) {
    await this.auth.admin(auth);
    const parsed = z.coerce.number().int().min(1).max(10000).default(1).safeParse(query);
    if (!parsed.success) throw new BadRequestException('Page invalide.');
    const page = parsed.data;
    const [players, total] = await Promise.all([
      this.db.player.findMany({ skip: (page - 1) * 25, take: 25, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: { id: true, name: true, email: true, role: true, suspendedAt: true, createdAt: true, _count: { select: { agents: true } } } }),
      this.db.player.count(),
    ]);
    return { players, total, page, pages: Math.max(1, Math.ceil(total / 25)) };
  }

  @Post('admin/players/:id/access')
  async access(@Headers('authorization') auth: string, @Param('id') id: string, @Body() body: unknown) {
    const actorId = await this.auth.admin(auth);
    const parsed = z.object({ suspended: z.boolean() }).strict().safeParse(body);
    if (!parsed.success) throw new BadRequestException('Action invalide.');
    return this.db.$transaction(async tx => {
      const target = await tx.player.findUnique({ where: { id }, select: { role: true, suspendedAt: true } });
      if (!target) throw new NotFoundException('Joueur introuvable.');
      if (id === actorId || target.role === 'admin') throw new ForbiddenException('Un administrateur ne peut pas être suspendu ici.');
      const suspended = parsed.data.suspended;
      if (Boolean(target.suspendedAt) !== suspended) {
        await tx.player.update({ where: { id }, data: { suspendedAt: suspended ? new Date() : null } });
        if (suspended) {
          await tx.session.deleteMany({ where: { playerId: id } });
          await tx.agent.updateMany({ where: { ownerId: id }, data: { tokenHash: null } });
        }
        await tx.adminAudit.create({ data: { actorId, playerId: id, action: suspended ? 'suspend' : 'restore' } });
      }
      return { id, suspended };
    });
  }
}
