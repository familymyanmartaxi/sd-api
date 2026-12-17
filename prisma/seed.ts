import 'dotenv/config';
import { hashPassword } from 'better-auth/crypto';
import { prisma } from '../src/lib/db.js';

async function main() {
  const driverPassword = await hashPassword('Driver@12345');
  const userPassword = await hashPassword('User@12345');

  const driverUserId = 'seed_driver_user_1';
  const riderUserId = 'seed_rider_user_1';
  const adminUserId = 'seed_admin_user_1';

  await prisma.user.upsert({
    where: { email: 'driver@shwedawei.local' },
    create: {
      id: driverUserId,
      name: 'Aung Ko Ko',
      email: 'driver@shwedawei.local',
      emailVerified: true,
      role: 'DRIVER',
      phone: '09123456789',
    },
    update: {
      name: 'Aung Ko Ko',
      role: 'DRIVER',
      emailVerified: true,
    },
  });

  const driverUser = await prisma.user.findUniqueOrThrow({
    where: { email: 'driver@shwedawei.local' },
  });

  await prisma.account.upsert({
    where: { id: 'seed_driver_account' },
    create: {
      id: 'seed_driver_account',
      accountId: driverUser.id,
      providerId: 'credential',
      userId: driverUser.id,
      password: driverPassword,
    },
    update: { password: driverPassword },
  });

  const driver = await prisma.driver.upsert({
    where: { userId: driverUser.id },
    create: {
      userId: driverUser.id,
      status: 'ONLINE',
      rating: 4.9,
      totalTrips: 1256,
      isActive: true,
      profile: {
        create: {
          displayName: 'Aung Ko Ko',
          city: 'Yangon',
        },
      },
      payment: {
        create: {
          kpayAccountName: 'Aung Ko Ko',
          kpayPhone: '09123456789',
        },
      },
    },
    update: { isActive: true, status: 'ONLINE' },
  });

  await prisma.user.upsert({
    where: { email: 'user@shwedawei.local' },
    create: {
      id: riderUserId,
      name: 'Ma Aye',
      email: 'user@shwedawei.local',
      emailVerified: true,
      role: 'USER',
      phone: '09987654321',
    },
    update: { role: 'USER', emailVerified: true },
  });

  const rider = await prisma.user.findUniqueOrThrow({
    where: { email: 'user@shwedawei.local' },
  });

  await prisma.account.upsert({
    where: { id: 'seed_rider_account' },
    create: {
      id: 'seed_rider_account',
      accountId: rider.id,
      providerId: 'credential',
      userId: rider.id,
      password: userPassword,
    },
    update: { password: userPassword },
  });

  await prisma.user.upsert({
    where: { email: 'admin@shwedawei.local' },
    create: {
      id: adminUserId,
      name: 'SD Admin',
      email: 'admin@shwedawei.local',
      emailVerified: true,
      role: 'ADMIN',
    },
    update: { role: 'ADMIN' },
  });

  const route = await prisma.route.upsert({
    where: {
      fromCity_toCity: { fromCity: 'Yangon', toCity: 'Dawei' },
    },
    create: {
      fromCity: 'Yangon',
      toCity: 'Dawei',
      durationMins: 540,
      distanceKm: 620,
    },
    update: { isActive: true },
  });

  await prisma.route.upsert({
    where: {
      fromCity_toCity: { fromCity: 'Dawei', toCity: 'Yangon' },
    },
    create: {
      fromCity: 'Dawei',
      toCity: 'Yangon',
      durationMins: 540,
      distanceKm: 620,
    },
    update: { isActive: true },
  });

  let car = await prisma.car.findFirst({
    where: { driverId: driver.id, plateNumber: 'YGN-1234' },
  });
  if (!car) {
    car = await prisma.car.create({
      data: {
        driverId: driver.id,
        plateNumber: 'YGN-1234',
        brand: 'Scania',
        model: '2+1',
        carType: 'VIP - Scania (2+1)',
        color: 'White',
        seatCapacity: 12,
        layoutRows: 4,
        layoutCols: 3,
        seats: {
          create: ['A', 'B', 'C'].flatMap((col, colIdx) =>
            [1, 2, 3, 4].map((row) => ({
              seatLabel: `${col}${row}`,
              row,
              col: colIdx + 1,
            })),
          ),
        },
      },
    });
  }

  const departureAt = new Date();
  departureAt.setDate(departureAt.getDate() + 1);
  departureAt.setHours(20, 0, 0, 0);
  const arrivalAt = new Date(departureAt);
  arrivalAt.setHours(arrivalAt.getHours() + 9);

  const existingTrip = await prisma.trip.findFirst({
    where: {
      driverId: driver.id,
      routeId: route.id,
      carId: car.id,
      departureAt,
    },
  });

  if (!existingTrip) {
    const carSeats = await prisma.carSeat.findMany({
      where: { carId: car.id, isActive: true },
    });
    const trip = await prisma.trip.create({
      data: {
        driverId: driver.id,
        carId: car.id,
        routeId: route.id,
        departureAt,
        arrivalAt,
        pricePerSeat: 65000,
        status: 'ASSIGNED',
        seats: {
          create: carSeats.map((s) => ({
            carSeatId: s.id,
            seatLabel: s.seatLabel,
            status:
              s.seatLabel === 'A1' ||
              s.seatLabel === 'B1' ||
              s.seatLabel === 'C1'
                ? 'LOCKED'
                : 'AVAILABLE',
          })),
        },
      },
    });
    console.log(`Seeded trip ${trip.id} for ${departureAt.toISOString()}`);
  }

  console.log('Seed complete.');
  console.log('Driver login: driver@shwedawei.local / Driver@12345');
  console.log('User login:   user@shwedawei.local / User@12345');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
