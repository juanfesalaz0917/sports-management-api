import { UnauthorizedException } from '@nestjs/common';
import { Aficionado } from '../aficionados/entities/aficionado.entity';
import { Mensaje } from './entities/mensaje.entity';
import { MensajeResponse } from './dto/chat.dtos';

/** Extrae el token de un header "Authorization: Bearer <token>". */
export function extraerToken(authorization?: string): string {
  if (!authorization) throw new UnauthorizedException('Token no proporcionado');
  const [tipo, token] = authorization.split(' ');
  if (tipo !== 'Bearer' || !token) {
    throw new UnauthorizedException('Formato de token no válido (use Bearer <token>)');
  }
  return token;
}

/** Sala de Socket.IO privada de un aficionado: todas sus pestañas/conexiones la comparten. */
export const salaDe = (aficionadoId: number): string => `aficionado:${aficionadoId}`;

/** Nombre visible de un aficionado (nombre + apellido, con respaldo si no tiene datos). */
export function nombreVisible(aficionado?: Aficionado | null, aficionadoId?: number): string {
  const nombre = [aficionado?.nombre, aficionado?.apellido].filter(Boolean).join(' ').trim();
  return nombre || `Hincha #${aficionadoId ?? aficionado?.id ?? ''}`.trim();
}

/** Serializa un mensaje desde la perspectiva de quien lo recibe o consulta. */
export function toMensajeResponse(mensaje: Mensaje, consultorAficionadoId: number): MensajeResponse {
  return {
    id: Number(mensaje.id),
    conversacionId: Number(mensaje.idConversacion),
    emisorId: Number(mensaje.idAficionadoEmisor),
    contenido: mensaje.contenido,
    fechaEnvio: mensaje.fechaEnvio,
    leido: Boolean(mensaje.leido),
    propio: Number(mensaje.idAficionadoEmisor) === consultorAficionadoId,
  };
}
