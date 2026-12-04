import { createHash, randomBytes, randomInt } from "node:crypto";

/** Token opaco de 32 bytes em hexadecimal. Nunca e guardado em texto no banco. */
export function generateToken(): string {
  return randomBytes(32).toString("hex");
}

/** Hash usado para localizar o token no banco sem armazenar o valor original. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// Sem caracteres ambíguos (0/O, 1/l/I) para poder ditar por telefone.
const PROVISIONAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** Senha provisoria legivel, exibida uma unica vez ao admin. Nunca enviada por mensagem. */
export function generateProvisionalPassword(length = 12): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += PROVISIONAL_ALPHABET[randomInt(PROVISIONAL_ALPHABET.length)];
  }
  return out;
}

/** Regra de forca de senha: 8-72, com letra e numero. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8 || password.length > 72) {
    return "A senha deve ter de 8 a 72 caracteres";
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "A senha precisa ter pelo menos uma letra e um número";
  }
  return null;
}
