import { Router } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db, auth, fail } from '../lib.js';

const r = Router();
const phone = z.string().regex(/^\+[1-9]\d{9,14}$/, 'Use +91XXXXXXXXXX format');
const hash = s => crypto.createHmac('sha256', process.env.JWT_SECRET).update(s).digest('hex');
r.use('/auth', rateLimit({ windowMs: 15 * 60_000, limit: 20 }));

r.post('/auth/send-otp', async (req, res) => {
  const p = z.object({ phone }).parse(req.body).phone;
  const old = await db.otp.findUnique({ where: { phone: p } });
  if (old && Date.now() - old.sentAt < 60_000) throw fail(429, 'Wait 60 seconds');
  const code = String(crypto.randomInt(100000, 1000000));
  const data = { codeHash: hash(code), expiresAt: new Date(Date.now() + 300_000), attempts: 0, sentAt: new Date() };
  await db.otp.upsert({ where: { phone: p }, update: data, create: { phone: p, ...data } });
  // TODO: send through WhatsApp/SMS. Printed only in development.
  if (process.env.NODE_ENV === 'development') console.log(`OTP ${p}: ${code}`);
  res.json({ ok: true });
});

r.post('/auth/verify-otp', async (req, res) => {
  const b = z.object({ phone, code: z.string().length(6), name: z.string().min(2).optional() }).parse(req.body);
  const tried = await db.otp.updateMany({
    where: { phone: b.phone, attempts: { lt: 5 }, expiresAt: { gt: new Date() } },
    data: { attempts: { increment: 1 } },
  });
  const otp = await db.otp.findUnique({ where: { phone: b.phone } });
  if (!tried.count || otp?.codeHash !== hash(b.code)) throw fail(400, 'Invalid or expired OTP');
  let user = await db.user.findUnique({ where: { phone: b.phone } });
  if (!user) {
    if (!b.name) throw fail(400, 'Name required for new user');
    user = await db.user.create({ data: { phone: b.phone, name: b.name,
      roles: { create: { role: { connect: { name: 'CUSTOMER' } } } } } });
  }
  await db.otp.delete({ where: { phone: b.phone } });
  res.json({ token: jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '7d' }) });
});

r.get('/me', auth, (req, res) => res.json(req.user));

r.post('/me/roles', auth, async (req, res) => {
  const { role } = z.object({ role: z.enum(['SELLER', 'SERVICE_PROVIDER', 'ROOM_OWNER']) }).parse(req.body);
  const { id: roleId } = await db.role.findUniqueOrThrow({ where: { name: role } });
  await db.userRole.upsert({ where: { userId_roleId: { userId: req.user.id, roleId } },
    update: {}, create: { userId: req.user.id, roleId } });
  res.json({ ok: true });
});
export default r;
