import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

// El decorador de inyección no interviene en estas pruebas unitarias; se aísla para no
// cargar @nestjs/typeorm (ESM) en Jest.
jest.mock('@nestjs/typeorm', () => ({ InjectRepository: () => () => undefined }));

import { ChatService, EmisorChat } from './chat.service';
import { ChatSecurityClient } from './chat-security.client';
import { Conversacion } from './entities/conversacion.entity';
import { Mensaje } from './entities/mensaje.entity';
import { toMensajeResponse } from './chat.helpers';
import { Aficionado } from '../aficionados/entities/aficionado.entity';

const repo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  findAndCount: jest.fn(),
  count: jest.fn(),
  create: jest.fn((x: unknown) => x),
  save: jest.fn(async (x: any) => ({ id: 10, fechaCreacion: new Date(), ...x })),
  update: jest.fn(),
});

describe('ChatService (reglas del chat)', () => {
  let conversaciones: ReturnType<typeof repo>;
  let mensajes: ReturnType<typeof repo>;
  let aficionados: ReturnType<typeof repo>;
  let security: jest.Mocked<Pick<ChatSecurityClient, 'obtenerUsuarioActual' | 'buscarUsuarioPorCorreo'>>;
  let service: ChatService;

  const emisor: EmisorChat = {
    token: 't',
    usuario: { id: 1, name: 'Laura', email: 'laura@x.com', roles: ['AFICIONADO'] },
    aficionadoId: 5,
  };

  beforeEach(() => {
    conversaciones = repo();
    mensajes = repo();
    aficionados = repo();
    security = {
      obtenerUsuarioActual: jest.fn(),
      buscarUsuarioPorCorreo: jest.fn(),
    };
    service = new ChatService(
      conversaciones as any,
      mensajes as any,
      aficionados as any,
      security as unknown as ChatSecurityClient,
    );
  });

  it('rechaza un mensaje vacío o solo con espacios', async () => {
    await expect(service.enviarMensaje(5, 1, '   ')).rejects.toBeInstanceOf(BadRequestException);
    expect(mensajes.save).not.toHaveBeenCalled();
  });

  it('rechaza mensajes de más de 1000 caracteres', async () => {
    await expect(service.enviarMensaje(5, 1, 'a'.repeat(1001))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('no permite escribir en una conversación en la que no se participa', async () => {
    conversaciones.findOne.mockResolvedValue({ id: 1, idAficionado1: 2, idAficionado2: 3 });
    await expect(service.enviarMensaje(5, 1, 'hola')).rejects.toBeInstanceOf(ForbiddenException);
    expect(mensajes.save).not.toHaveBeenCalled();
  });

  it('guarda el mensaje con el remitente de la sesión y devuelve el otro participante', async () => {
    conversaciones.findOne.mockResolvedValue({ id: 1, idAficionado1: 5, idAficionado2: 9 });
    const { mensaje, destinoId } = await service.enviarMensaje(5, 1, '  ¡Vamos!  ');
    expect(mensaje.idAficionadoEmisor).toBe(5);
    expect(mensaje.contenido).toBe('¡Vamos!');
    expect(mensaje.leido).toBe(false);
    expect(destinoId).toBe(9);
  });

  it('informa cuando el destinatario no existe en seguridad', async () => {
    security.buscarUsuarioPorCorreo.mockResolvedValue(null);
    await expect(service.buscarDestinatario(emisor, 'nadie@x.com')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('informa cuando el destinatario existe pero no tiene perfil de aficionado', async () => {
    security.buscarUsuarioPorCorreo.mockResolvedValue({ id: 7, name: 'Sin perfil', email: 'a@x.com', roles: [] });
    aficionados.findOne.mockResolvedValue(null);
    await expect(service.buscarDestinatario(emisor, 'a@x.com')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reemplaza el nombre genérico del perfil por el nombre de la cuenta', async () => {
    security.buscarUsuarioPorCorreo.mockResolvedValue({ id: 9, name: 'Mateo Rivera', email: 'm@x.com', roles: [] });
    aficionados.findOne.mockResolvedValue({ id: 2, usuarioId: 9, nombre: 'Usuario 9' });
    const destinatario = await service.buscarDestinatario(emisor, 'm@x.com');
    expect(destinatario.nombre).toBe('Mateo Rivera');
    expect(aficionados.update).toHaveBeenCalledWith({ id: 2 }, { nombre: 'Mateo Rivera' });
  });

  it('no permite iniciar un chat consigo mismo', async () => {
    security.buscarUsuarioPorCorreo.mockResolvedValue({ id: 1, name: 'Laura', email: 'laura@x.com', roles: [] });
    aficionados.findOne.mockResolvedValue({ id: 5, usuarioId: 1 } as Aficionado);
    await expect(service.buscarDestinatario(emisor, 'laura@x.com')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('continúa la conversación existente en lugar de crear otra (par normalizado menor-mayor)', async () => {
    security.buscarUsuarioPorCorreo.mockResolvedValue({ id: 9, name: 'Mateo', email: 'm@x.com', roles: [] });
    aficionados.findOne.mockImplementation(async ({ where }: any) => {
      if (where.usuarioId === 9) return { id: 2, nombre: 'Mateo', apellido: 'Rivera' };
      if (where.id === 2) return { id: 2, nombre: 'Mateo', apellido: 'Rivera' };
      return { id: 5, nombre: 'Laura', apellido: 'Gómez' };
    });
    const existente: Conversacion = { id: 33, idAficionado1: 2, idAficionado2: 5, fechaCreacion: new Date() };
    conversaciones.findOne.mockResolvedValue(existente);
    mensajes.findOne.mockResolvedValue(null);
    mensajes.count.mockResolvedValue(0);

    const { creada, conversacion } = await service.crearOObtenerConversacion(emisor, 'm@x.com');

    expect(creada).toBe(false);
    expect(conversaciones.save).not.toHaveBeenCalled();
    expect(conversaciones.findOne).toHaveBeenCalledWith({ where: { idAficionado1: 2, idAficionado2: 5 } });
    expect(conversacion.otroUsuario.nombre).toBe('Mateo Rivera');
  });
});

describe('toMensajeResponse', () => {
  it('marca como propio solo para quien lo envió', () => {
    const mensaje = { id: 1, idConversacion: 1, idAficionadoEmisor: 5, contenido: 'hola', fechaEnvio: new Date(), leido: false } as Mensaje;
    expect(toMensajeResponse(mensaje, 5).propio).toBe(true);
    expect(toMensajeResponse(mensaje, 9).propio).toBe(false);
  });
});
