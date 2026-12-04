import { Global, Module } from "@nestjs/common";
import { AuditService } from "./audit.service";

/** Auditoria disponível em qualquer módulo (admin, media, etc.). */
@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
