import { Transform, Type } from 'class-transformer';
import { IsEmail, IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';
import { PageQueryDto } from '../../../core/pagination/page-query.dto';

export const MAX_LONGITUD_MENSAJE = 1000;

/** Normaliza un texto: quita espacios de los extremos. */
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class BuscarDestinatarioQueryDto {
  @Transform(trim)
  @IsEmail({}, { message: 'El correo del destinatario no es válido' })
  correo!: string;
}

export class CrearConversacionDto {
  @Transform(trim)
  @IsEmail({}, { message: 'El correo del destinatario no es válido' })
  correo!: string;
}

export class EnviarMensajeDto {
  @Transform(trim)
  @IsString({ message: 'El contenido debe ser texto' })
  @IsNotEmpty({ message: 'No se permite enviar mensajes vacíos' })
  @MaxLength(MAX_LONGITUD_MENSAJE, { message: `El mensaje no puede superar ${MAX_LONGITUD_MENSAJE} caracteres` })
  contenido!: string;
}

export class ConversacionIdParamDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id!: number;
}

export class MensajesQueryDto extends PageQueryDto {}

/** Cuerpo de eventos WebSocket que actúan sobre una conversación. */
export class ConversacionWsDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  conversacionId!: number;
}

export class EnviarMensajeWsDto extends ConversacionWsDto {
  @Transform(trim)
  @IsString({ message: 'El contenido debe ser texto' })
  @IsNotEmpty({ message: 'No se permite enviar mensajes vacíos' })
  @MaxLength(MAX_LONGITUD_MENSAJE, { message: `El mensaje no puede superar ${MAX_LONGITUD_MENSAJE} caracteres` })
  contenido!: string;
}

/** Usuario de ms_security tal como lo devuelve /api/auth/me o la búsqueda por correo. */
export interface UsuarioSeguridad {
  id: number;
  name: string;
  email: string;
  roles: string[];
}

export interface DestinatarioResponse {
  aficionadoId: number;
  nombre: string;
  roles: string[];
}

export interface OtroUsuarioResponse {
  aficionadoId: number;
  nombre: string;
}

export interface MensajeResponse {
  id: number;
  conversacionId: number;
  emisorId: number;
  contenido: string;
  fechaEnvio: Date;
  leido: boolean;
  /** true si lo envió quien consulta (depende del usuario que lo recibe). */
  propio: boolean;
}

export interface ConversacionResponse {
  id: number;
  creadaEn: Date;
  otroUsuario: OtroUsuarioResponse;
  ultimoMensaje: MensajeResponse | null;
  noLeidos: number;
}
