import { PrismaClient, RoleName } from '@prisma/client';
const db = new PrismaClient();
for (const name of Object.values(RoleName))
  await db.role.upsert({ where: { name }, update: {}, create: { name } });
await db.$disconnect();
