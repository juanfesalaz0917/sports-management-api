import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';
import { UsuarioSeguridad } from './dto/chat.dtos';

/**
 * Cliente de ms_security para el chat. Toda identidad sale del servicio de seguridad
 * (firma del JWT verificada allí), nunca se decodifica el token localmente.
 */
@Injectable()
export class ChatSecurityClient {
  private readonly logger = new Logger(ChatSecurityClient.name);
  private static readonly TIMEOUT_MS = 4000;

  constructor(private readonly configService: ConfigService) {}

  /** GET /api/auth/me: identidad del usuario dueño del token. */
  async obtenerUsuarioActual(token: string): Promise<UsuarioSeguridad> {
    try {
      const { data } = await axios.get<UsuarioSeguridad>(`${this.baseUrl()}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: ChatSecurityClient.TIMEOUT_MS,
      });
      return data;
    } catch (error) {
      throw this.traducirError(error);
    }
  }

  /**
   * Busca un usuario por correo. Devuelve null si no existe.
   * ms_security exige que quien consulta tenga permiso para crear chats.
   */
  async buscarUsuarioPorCorreo(token: string, correo: string): Promise<UsuarioSeguridad | null> {
    try {
      const { data } = await axios.get<UsuarioSeguridad>(
        `${this.baseUrl()}/api/internal/security/usuarios/por-correo`,
        {
          params: { correo },
          headers: { Authorization: `Bearer ${token}` },
          timeout: ChatSecurityClient.TIMEOUT_MS,
        },
      );
      return data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) return null;
      throw this.traducirError(error);
    }
  }

  /**
   * Valida permiso (método + URL) para el usuario del token.
   * Ante cualquier fallo responde false: en WebSocket se niega por defecto.
   */
  async tienePermiso(token: string, method: string, url: string): Promise<boolean> {
    try {
      const { data } = await axios.post<{ allowed: boolean }>(
        `${this.baseUrl()}/api/internal/security/permissions-validation`,
        { url, method },
        {
          headers: { Authorization: `Bearer ${token}` },
          timeout: ChatSecurityClient.TIMEOUT_MS,
        },
      );
      return data?.allowed === true;
    } catch (error) {
      this.logger.warn(`Validación de permiso fallida para ${method} ${url}: ${(error as Error).message}`);
      return false;
    }
  }

  private baseUrl(): string {
    const url = this.configService.get<string>('MS_SECURITY');
    if (!url) throw new ServiceUnavailableException('Servicio de seguridad no configurado');
    return url.replace(/\/+$/, '');
  }

  private traducirError(error: unknown): Error {
    if (axios.isAxiosError(error)) {
      const status = (error as AxiosError).response?.status;
      if (status === 401) return new UnauthorizedException('Token inválido o expirado');
      if (status === 403) return new ForbiddenException('No tiene permiso para usar el chat');
      this.logger.warn(`ms_security respondió ${status ?? error.code} en el chat`);
    }
    return new ServiceUnavailableException('No se pudo validar la sesión con el servicio de seguridad');
  }
}
