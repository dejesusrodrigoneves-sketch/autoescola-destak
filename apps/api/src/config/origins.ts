/**
 * Origens autorizadas a chamar a API com credenciais.
 *
 * Em producao a lista vem de CORS_ORIGINS e precisa ser explicita.
 * Em desenvolvimento, sem a variavel, liberamos o Vite para nao travar o
 * trabalho local — mas nunca em producao.
 */
export function allowedOrigins(): string[] {
  const configured = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (configured.length > 0) return configured;

  if (process.env.NODE_ENV === "production") return [];

  return ["http://localhost:5173", "http://127.0.0.1:5173"];
}
