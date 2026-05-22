/**
 * Equivalente al enum Role en prisma/schema.prisma (ADMIN, CASHIER).
 * Conservar aquí permite usar Role en decoradores sin depender del cliente generado.
 */
export const Role = {
  ADMIN: 'ADMIN',
  CASHIER: 'CASHIER',
} as const;

export type Role = (typeof Role)[keyof typeof Role];
