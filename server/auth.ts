import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { db } from "./db.js";
import { PASSWORD_MIN, settings } from "../shared/schema.js";

// Password iniziale finché non viene cambiata dal pannello.
const INITIAL_PASSWORD = "promoapp";
const KEY = "admin_password_hash";

declare module "express-session" {
  interface SessionData {
    admin?: boolean;
  }
}

async function storedHash(): Promise<string | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY)).limit(1);
  return typeof row?.value === "string" ? row.value : null;
}

export async function checkPassword(password: string): Promise<boolean> {
  const hash = await storedHash();
  if (!hash) return password === INITIAL_PASSWORD;
  return bcrypt.compare(password, hash);
}

export async function isInitialPassword(): Promise<boolean> {
  return (await storedHash()) === null;
}

export async function setPassword(password: string): Promise<void> {
  if (password.length < PASSWORD_MIN) throw new Error(`La password deve avere almeno ${PASSWORD_MIN} caratteri.`);
  const hash = await bcrypt.hash(password, 12);
  await db.insert(settings).values({ key: KEY, value: hash }).onConflictDoUpdate({ target: settings.key, set: { value: hash } });
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.session.admin) return next();
  res.status(401).json({ error: "Accesso richiesto" });
}

// Limite tentativi di accesso: 10 ogni 15 minuti per indirizzo IP (in memoria, senza timer).
const attempts = new Map<string, { count: number; first: number }>();
const WINDOW = 15 * 60 * 1000;
export function tooManyAttempts(ip: string): boolean {
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || now - a.first > WINDOW) {
    attempts.set(ip, { count: 1, first: now });
    if (attempts.size > 1000) {
      for (const [k, v] of attempts) if (now - v.first > WINDOW) attempts.delete(k);
    }
    return false;
  }
  a.count += 1;
  return a.count > 10;
}
export function resetAttempts(ip: string): void {
  attempts.delete(ip);
}
