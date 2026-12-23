import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
export const db = new PrismaClient();
if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET missing');

export const fail = (status, message) => Object.assign(new Error(message), { status });

export async function auth(req, _res, next) {
  let id;
  try { id = jwt.verify(req.headers.authorization?.split(' ')[1], process.env.JWT_SECRET).sub; }
  catch { throw fail(401, 'Login required'); }
  const user = await db.user.findUnique({ where: { id }, include: { roles: { include: { role: true } } } });
  if (!user) throw fail(401, 'Login required');
  req.user = { id, name: user.name, phone: user.phone, roles: user.roles.map(r => r.role.name) };
  next();
}
export const allow = (...roles) => (req, _res, next) => {
  if (!roles.some(r => req.user.roles.includes(r))) throw fail(403, 'Not allowed');
  next();
};
export const page = q => {
  const n = Math.max(1, Math.floor(Number(q.page)) || 1);
  return { skip: (n - 1) * 20, take: 20 };
};
