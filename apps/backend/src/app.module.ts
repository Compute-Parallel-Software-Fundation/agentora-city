import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { WorldService } from './world.service';
import { PrismaClient } from '@prisma/client';
import { database } from './database';
import { Rentals } from './rentals';
import { Contracts } from './contracts';
import { AuthService, configuredIdentity } from './auth';
import { AdminController } from './admin';
@Module({ controllers: [AppController, AdminController], providers: [WorldService, Rentals, Contracts,
  { provide: PrismaClient, useFactory: () => database() },
  { provide: AuthService, inject: [PrismaClient], useFactory: (db: PrismaClient) => new AuthService(db, configuredIdentity(), process.env.AVW_ADMIN_EMAIL) },
] })
export class AppModule {}