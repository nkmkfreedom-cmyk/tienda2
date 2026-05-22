const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.branch
  .findMany({ include: { products: { take: 1 } } })
  .then((b) => console.log(JSON.stringify(b, null, 2)))
  .finally(() => p.$disconnect());
