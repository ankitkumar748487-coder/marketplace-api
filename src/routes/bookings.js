import { Router } from 'express';
import { z } from 'zod';
import { db, auth, page, fail } from '../lib.js';

const r = Router();

r.post('/bookings', auth, async (req, res) => {
  const b = z.object({ roomId: z.string().uuid().optional(), providerId: z.string().uuid().optional(),
    startAt: z.coerce.date(), endAt: z.coerce.date() })
    .refine(v => !!v.roomId !== !!v.providerId, 'Send either roomId or providerId')
    .refine(v => v.startAt > new Date() && v.endAt > v.startAt, 'Invalid dates')
    .parse(req.body);
  const days = Math.ceil((b.endAt - b.startAt) / 86_400_000);
  const booking = await db.$transaction(async tx => {
    let amount;
    if (b.roomId) {
      const room = await tx.room.findFirst({ where: { id: b.roomId, isAvailable: true } });
      if (!room) throw fail(404, 'Room not available');
      amount = room.rent.mul(Math.ceil(days / 30)); // rent = per month
    } else {
      const p = await tx.serviceProviderProfile.findFirst({ where: { id: b.providerId, status: 'VERIFIED' } });
      if (!p) throw fail(404, 'Provider not available');
      amount = p.rate.mul(days);
    }
    const clash = await tx.booking.findFirst({ where: {
      roomId: b.roomId, providerId: b.providerId, status: { in: ['PENDING', 'CONFIRMED'] },
      startAt: { lt: b.endAt }, endAt: { gt: b.startAt } } });
    if (clash) throw fail(409, 'Already booked for these dates');
    return tx.booking.create({ data: { ...b, amount, customerId: req.user.id } });
  }, { isolationLevel: 'Serializable' });
  res.status(201).json(booking);
});

const mine = id => ({ OR: [{ customerId: id }, { room: { ownerId: id } }, { provider: { userId: id } }] });

r.get('/bookings', auth, async (req, res) =>
  res.json(await db.booking.findMany({ ...page(req.query), where: mine(req.user.id), orderBy: { startAt: 'desc' } })));

r.patch('/bookings/:id', auth, async (req, res) => {
  const { status } = z.object({ status: z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED']) }).parse(req.body);
  const bk = await db.booking.findFirst({ where: { id: req.params.id, ...mine(req.user.id) } });
  if (!bk) throw fail(404, 'Booking not found');
  if (bk.customerId === req.user.id && status !== 'CANCELLED') throw fail(403, 'You can only cancel');
  const from = status === 'CONFIRMED' ? ['PENDING'] : status === 'COMPLETED' ? ['CONFIRMED'] : ['PENDING', 'CONFIRMED'];
  const ok = await db.booking.updateMany({ where: { id: bk.id, status: { in: from } }, data: { status } });
  if (!ok.count) throw fail(409, 'Status change not allowed');
  res.json({ ok: true });
});
export default r;
