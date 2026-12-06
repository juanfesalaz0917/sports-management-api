import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Conversación privada entre exactamente dos aficionados (HU-GH-01).
 * Invariante: idAficionado1 < idAficionado2 (el par se normaliza en ChatService),
 * así no pueden existir dos conversaciones entre los mismos usuarios.
 */
@Entity('conversacion')
export class Conversacion {
  @PrimaryGeneratedColumn({ name: 'id_conversacion', type: 'bigint' })
  id!: number;

  @Column({ name: 'id_aficionado_1', type: 'bigint' })
  idAficionado1!: number;

  @Column({ name: 'id_aficionado_2', type: 'bigint' })
  idAficionado2!: number;

  @CreateDateColumn({ name: 'fecha_creacion', type: 'datetime' })
  fechaCreacion!: Date;
}
