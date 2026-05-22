import { Decimal } from "@prisma/client/runtime/library";
import {
  PromotionKind,
  PrismaClient,
  ProductUnit,
  Role,
} from ".prisma/client";
import { hash } from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  await prisma.sale.deleteMany({});
  await prisma.inventoryMovement.deleteMany({});
  await prisma.promotion.deleteMany({});
  await prisma.product.deleteMany({});
  await prisma.category.deleteMany({});
  await prisma.auditLog.deleteMany({});
  await prisma.cashRegisterShift.deleteMany({});
  await prisma.user.deleteMany({});
  await prisma.branch.deleteMany({});

  const branch = await prisma.branch.create({
    data: { name: "Sede Demo", address: "Av. Ejemplo 123" },
  });

  const adminPass = process.env.SEED_ADMIN_PASSWORD ?? "Admin123!";
  const cashierPass = process.env.SEED_CASHIER_PASSWORD ?? "Cajero123!";

  await prisma.user.createMany({
    data: [
      {
        email: "admin@tienda.demo",
        passwordHash: await hash(adminPass, 10),
        role: Role.ADMIN,
        branchId: branch.id,
        fullName: "Admin Demo",
      },
      {
        email: "cajero@tienda.demo",
        passwordHash: await hash(cashierPass, 10),
        role: Role.CASHIER,
        branchId: branch.id,
        fullName: "Cajera Demo",
      },
    ],
  });

  const catAbarrotes = await prisma.category.create({
    data: { branchId: branch.id, name: "Abarrotes" },
  });

  const catBebidas = await prisma.category.create({
    data: { branchId: branch.id, name: "Bebidas y snacks" },
  });

  const arroz = await prisma.product.create({
    data: {
      branchId: branch.id,
      sku: "ARR-001",
      barcode: "750100010001",
      name: "Arroz 1kg",
      salePrice: new Decimal(8490),
      costPrice: new Decimal(5920),
      stock: new Decimal(240),
      unit: ProductUnit.UNIT,
      brand: "Grano Norte",
      categoryId: catAbarrotes.id,
      minStock: new Decimal(20),
    },
  });

  const cola = await prisma.product.create({
    data: {
      branchId: branch.id,
      sku: "COL-050",
      barcode: "750100050050",
      name: "Cola botella",
      salePrice: new Decimal(3590),
      costPrice: new Decimal(2250),
      stock: new Decimal(100),
      unit: ProductUnit.UNIT,
      brand: "Popular",
      categoryId: catBebidas.id,
      minStock: new Decimal(10),
    },
  });

  const pastel = await prisma.product.create({
    data: {
      branchId: branch.id,
      sku: "PAS-099",
      name: "Pastel marca X",
      salePrice: new Decimal(10990),
      costPrice: new Decimal(7820),
      stock: new Decimal(30),
      unit: ProductUnit.UNIT,
      categoryId: catBebidas.id,
      minStock: new Decimal(3),
    },
  });

  const start = new Date();
  start.setMinutes(start.getMinutes() - 60);
  const end = new Date();
  end.setFullYear(end.getFullYear() + 2);

  await prisma.promotion.createMany({
    data: [
      {
        branchId: branch.id,
        name: "Buy 2 arroz lleva la 3ª gratis",
        kind: PromotionKind.BXGY_FREE,
        priority: 500,
        active: true,
        startsAt: start,
        endsAt: end,
        ruleJson: { anchorProductId: arroz.id, buyQty: 2, freeQty: 1 },
      },
      {
        branchId: branch.id,
        name: "Combo cola + pastel",
        kind: PromotionKind.COMBO_FIXED,
        priority: 420,
        active: true,
        startsAt: start,
        endsAt: end,
        ruleJson: {
          fixedPrice: 13990,
          bundle: [
            { productId: cola.id, qty: 1 },
            { productId: pastel.id, qty: 1 },
          ],
        },
      },
      {
        branchId: branch.id,
        name: "-15% bebidas y snacks",
        kind: PromotionKind.PERCENT_SELECTED,
        priority: 300,
        active: true,
        startsAt: start,
        endsAt: end,
        ruleJson: { percent: 15, categoryIds: [catBebidas.id] },
      },
      {
        branchId: branch.id,
        name: "Lleva 5 colas paga 4",
        kind: PromotionKind.PAY_FOR_LESS,
        priority: 250,
        active: true,
        startsAt: start,
        endsAt: end,
        ruleJson: { buyQty: 5, payQty: 4, productIds: [cola.id] },
      },
      {
        branchId: branch.id,
        name: "-10% arroz fines de semana",
        kind: PromotionKind.SCHEDULE_WINDOWS,
        priority: 200,
        active: true,
        startsAt: start,
        endsAt: end,
        ruleJson: { percent: 10, productIds: [arroz.id], weekdays: [0, 6] },
      },
    ],
  });

  console.log("Seed demo listo:", branch.name);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
