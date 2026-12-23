import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import authRoutes from './routes/auth.js';
import listings from './routes/listings.js';
import orders from './routes/orders.js';
import bookings from './routes/bookings.js';

const app = express();
app.set('trust proxy', 1); // Render proxy
app.use(helmet(), cors(), express.json({ limit: '100kb' }));
app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/api', authRoutes, listings, orders, bookings);
app.use((err, _req, res, _next) => {
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0].message });
  const status = err.status || { P2025: 404, P2002: 409, P2034: 409 }[err.code] || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Server error' : err.code ? 'Request could not be completed' : err.message });
});
app.listen(process.env.PORT || 4000, () => console.log('API running'));
