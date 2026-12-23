import { Router } from 'express';
import { z } from 'zod';
import { db, auth, allow, page, fail } from '../lib.js';

const r = Router();
const money = z.number().positive().max(1e9);
const room = z.object({
  title: z.string().min(3), description: z.string().optional(), rent: money,
  address: z.string().min(5), city: z.string().min(2),
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
  images: z.array(z.string().url()).max(10).default([]), isAvailable: z.boolean().optional(),
});
const product = z.object({
  name: z.string().min(2), category: z.string(), unit: z.string(), price: money,
  stock: z.number().int().min(0), images: z.array(z.string().url()).max(10).default([]),
  isActive: z.boolean().optional(),
});
const patch = s => z.object(Object.fromEntries(Object.entries(s.shape).map(
  ([k, v]) => [k, (v instanceof z.ZodDefault ? v.removeDefault() : v).optional()])));

r.get('/rooms', async (req, res) => {
  const q = z.object({ city: z.string().optional(), maxRent: z.coerce.number().optional() }).parse(req.query);
  res.json(await db.room.findMany({ ...page(req.query), orderBy: { createdAt: 'desc' },
    where: { isAvailable: true, city: q.city && { equals: q.city, mode: 'insensitive' }, rent: { lte: q.maxRent } } }));
});
r.post('/rooms', auth, allow('ROOM_OWNER'), async (req, res) =>
  res.status(201).json(await db.room.create({ data: { ...room.parse(req.body), ownerId: req.user.id } })));
r.patch('/rooms/:id', auth, allow('ROOM_OWNER'), async (req, res) =>
  res.json(await db.room.update({ where: { id: req.params.id, ownerId: req.user.id }, data: patch(room).parse(req.body) })));

r.get('/products', async (req, res) => {
  const q = z.object({ category: z.string().optional(), search: z.string().optional() }).parse(req.query);
  res.json(await db.product.findMany({ ...page(req.query), orderBy: { createdAt: 'desc' },
    where: { isActive: true, category: q.category, name: q.search && { contains: q.search, mode: 'insensitive' } } }));
});
r.post('/products', auth, allow('SELLER'), async (req, res) =>
  res.status(201).json(await db.product.create({ data: { ...product.parse(req.body), sellerId: req.user.id } })));
r.patch('/products/:id', auth, allow('SELLER'), async (req, res) =>
  res.json(await db.product.update({ where: { id: req.params.id, sellerId: req.user.id }, data: patch(product).parse(req.body) })));

r.get('/providers', async (req, res) => {
  const q = z.object({ city: z.string().optional(), category: z.string().optional() }).parse(req.query);
  res.json(await db.serviceProviderProfile.findMany({ ...page(req.query),
    where: { status: 'VERIFIED', ...q }, include: { user: { select: { name: true } } } }));
});
r.put('/me/provider', auth, allow('SERVICE_PROVIDER'), async (req, res) => {
  const d = z.object({ category: z.string(), city: z.string(), bio: z.string().optional(),
    experience: z.number().int().min(0).optional(), rate: money }).parse(req.body);
  res.json(await db.serviceProviderProfile.upsert({ where: { userId: req.user.id },
    update: d, create: { ...d, userId: req.user.id } }));
});
r.patch('/admin/providers/:id', auth, allow('ADMIN'), async (req, res) => {
  const d = z.object({ status: z.enum(['VERIFIED', 'REJECTED']) }).parse(req.body);
  res.json(await db.serviceProviderProfile.update({ where: { id: req.params.id }, data: d }));
});
export default r;
