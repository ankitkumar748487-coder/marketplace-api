import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db, auth, page, fail } from '../lib.js';

const r = Router();

r.post('/orders', auth, async (req, res) => {
  const b = z.object({ address: z.string().min(5),
    items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().positive() })).min(1).max(50),
  }).parse(req.body);
  const order = await db.$transaction(async tx => {
    let total = new Prisma.Decimal(0);
    const items = [];
    for (const i of b.items) {
      const ok = await tx.product.updateMany({
        where: { id: i.productId, isActive: true, stock: { gte: i.quantity } },
        data: { stock: { decrement: i.quantity } } });
      if (!ok.count) throw fail(409, 'Product unavailable or out of stock');
      const { price } = await tx.product.findUnique({ where: { id: i.productId } });
      total = total.add(price.mul(i.quantity)); // price always from server
      items.push({ ...i, unitPrice: price });
    }
    return tx.order.create({ data: { buyerId: req.user.id, address: b.address,
      subtotal: total, total, items: { create: items } }, include: { items: true } });
  });
  res.status(201).json(order);
});

r.get('/orders', auth, async (req, res) =>
  res.json(await db.order.findMany({ ...page(req.query), where: { buyerId: req.user.id },
    include: { items: true }, orderBy: { createdAt: 'desc' } })));

r.post('/orders/:id/cancel', auth, async (req, res) => {
  await db.$transaction(async tx => {
    const ok = await tx.order.updateMany({
      where: { id: req.params.id, buyerId: req.user.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    if (!ok.count) throw fail(409, 'Order cannot be cancelled');
    for (const i of await tx.orderItem.findMany({ where: { orderId: req.params.id } }))
      await tx.product.update({ where: { id: i.productId }, data: { stock: { increment: i.quantity } } });
  });
  res.json({ ok: true });
});
export default r;
