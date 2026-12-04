import { SetMetadata } from "@nestjs/common";

export const ALLOW_PROVISIONAL_KEY = "auth:allowProvisional";

/**
 * Libera uma rota para quem ainda usa senha provisoria.
 * Fora desta lista, mustChangePassword=true so acessa trocar a senha/ver a si.
 */
export const AllowProvisional = () => SetMetadata(ALLOW_PROVISIONAL_KEY, true);
