import { z } from 'zod';

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const dateFilterQuerySchema = paginationQuerySchema.extend({
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const emailBodySchema = z.object({
  email: z.string().email().transform((v) => v.trim().toLowerCase()),
});

export const driverLoginBodySchema = z.object({
  email: z.string().email().transform((v) => v.trim().toLowerCase()),
  password: z.string().min(8).max(128),
});

export const updateUserProfileSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  phone: z.string().min(6).max(20).optional(),
  image: z.string().url().optional().nullable(),
});

export const updateDriverProfileSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  phone: z.string().min(6).max(20).optional(),
  image: z.string().url().optional().nullable(),
  displayName: z.string().min(1).max(120).optional(),
  bio: z.string().max(500).optional().nullable(),
  nrc: z.string().max(50).optional().nullable(),
  address: z.string().max(255).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  emergencyPhone: z.string().max(20).optional().nullable(),
  kpayAccountName: z.string().max(120).optional().nullable(),
  kpayPhone: z.string().max(20).optional().nullable(),
  bankName: z.string().max(120).optional().nullable(),
  bankAccount: z.string().max(80).optional().nullable(),
  status: z.enum(['ONLINE', 'OFFLINE']).optional(),
});

export const createCarSchema = z.object({
  plateNumber: z.string().min(2).max(30).transform((v) => v.trim().toUpperCase()),
  brand: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  carType: z.string().max(80).optional(),
  color: z.string().max(40).optional(),
  seatCapacity: z.number().int().min(1).max(80),
  layoutRows: z.number().int().min(1).max(20).default(4),
  layoutCols: z.number().int().min(1).max(6).default(3),
  imageUrl: z.string().url().optional().nullable(),
  /** Optional explicit seat labels; otherwise generated as A1, B1, C1... */
  seats: z
    .array(
      z.object({
        seatLabel: z.string().min(1).max(10),
        row: z.number().int().min(1),
        col: z.number().int().min(1),
      }),
    )
    .optional(),
});

export const updateCarSchema = z.object({
  plateNumber: z
    .string()
    .min(2)
    .max(30)
    .transform((v) => v.trim().toUpperCase())
    .optional(),
  brand: z.string().max(80).optional().nullable(),
  model: z.string().max(80).optional().nullable(),
  carType: z.string().max(80).optional().nullable(),
  color: z.string().max(40).optional().nullable(),
  seatCapacity: z.number().int().min(1).max(80).optional(),
  layoutRows: z.number().int().min(1).max(20).optional(),
  layoutCols: z.number().int().min(1).max(6).optional(),
  imageUrl: z.string().url().optional().nullable(),
  isActive: z.boolean().optional(),
});

export const createRouteSchema = z.object({
  fromCity: z.string().min(1).max(80).transform((v) => v.trim()),
  toCity: z.string().min(1).max(80).transform((v) => v.trim()),
  distanceKm: z.number().positive().optional(),
  durationMins: z.number().int().positive().optional(),
});

export const createTripSchema = z.object({
  routeId: z.string().min(1).optional(),
  fromCity: z.string().min(1).max(80).optional(),
  toCity: z.string().min(1).max(80).optional(),
  carId: z.string().min(1).optional(),
  departureAt: z.string().datetime({ offset: true }).or(z.string().min(10)),
  arrivalAt: z
    .string()
    .datetime({ offset: true })
    .or(z.string().min(10))
    .optional()
    .nullable(),
  pricePerSeat: z.number().positive(),
  notes: z.string().max(500).optional().nullable(),
});

export const assignTripCarSchema = z.object({
  carId: z.string().min(1),
  lockedSeatLabels: z.array(z.string().min(1).max(10)).default([]),
});

export const updateTripSeatsSchema = z.object({
  lockedSeatLabels: z.array(z.string().min(1).max(10)),
});

export const driverBookingsQuerySchema = dateFilterQuerySchema.extend({
  status: z
    .enum([
      'PENDING_PAYMENT',
      'AWAITING_VERIFICATION',
      'CONFIRMED',
      'COMPLETED',
      'CANCELLED',
      'EXPIRED',
    ])
    .optional(),
  tripStatus: z
    .enum(['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
    .optional(),
});

export const tripSearchQuerySchema = z.object({
  from: z.string().min(1).max(80),
  to: z.string().min(1).max(80),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Exact car id (optional). */
  carId: z.string().min(1).optional(),
  /**
   * Partial match against car brand, model, or carType
   * (e.g. "Scania", "VIP", "2+1").
   */
  car: z.string().min(1).max(80).optional(),
  /** Partial plate number match (case-insensitive). */
  plateNumber: z.string().min(1).max(30).optional(),
  /** Partial driver display/name match (case-insensitive). */
  driverName: z.string().min(1).max(120).optional(),
  /** Exact driver id. */
  driverId: z.string().min(1).optional(),
});

/** Public car picker for trip search (plate + driver name). */
export const publicCarListQuerySchema = z.object({
  from: z.string().min(1).max(80).optional(),
  to: z.string().min(1).max(80).optional(),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  plateNumber: z.string().min(1).max(30).optional(),
  driverName: z.string().min(1).max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const createBookingSchema = z.object({
  tripId: z.string().min(1),
  seatLabels: z.array(z.string().min(1).max(10)).min(1).max(20),
  travellers: z
    .array(
      z.object({
        seatLabel: z.string().min(1).max(10),
        fullName: z.string().min(1).max(120),
        phone: z.string().min(6).max(20),
        nrc: z.string().max(50).optional().nullable(),
        gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional().nullable(),
        email: z.string().email().optional().nullable(),
      }),
    )
    .min(1)
    .max(20),
  paymentMethod: z
    .enum(['KPAY', 'CASH', 'MOBILE_BANKING', 'CARD'])
    .default('KPAY'),
});

export const uploadPaymentSlipSchema = z.object({
  amount: z.coerce.number().positive().optional(),
  note: z.string().max(255).optional().nullable(),
  paymentRef: z.string().max(80).optional().nullable(),
});

export const verifyPaymentSchema = z.object({
  approve: z.boolean(),
  rejectReason: z.string().max(255).optional().nullable(),
});

export const myBookingsQuerySchema = paginationQuerySchema.extend({
  filter: z.enum(['UPCOMING', 'COMPLETED', 'CANCELLED', 'ALL']).default('ALL'),
});

export const tripsQuerySchema = dateFilterQuerySchema.extend({
  status: z
    .enum(['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
    .optional(),
});
