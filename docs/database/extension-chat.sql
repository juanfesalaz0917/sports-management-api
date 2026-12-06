-- =========================================================
-- EXTENSIÓN: Chat entre usuarios (HU-GH-01) - MySQL 8 / InnoDB
-- Requiere la tabla "aficionado" (id_aficionado BIGINT).
-- Ejecutar sobre la BD de negocio (torneos_deportivos / ms_negocio_deportes):
--   mysql -u <usuario> -p <bd> < extension-chat.sql
-- synchronize=false en TypeORM: este script es la fuente del esquema.
-- =========================================================

-- Conversación privada entre exactamente dos aficionados.
-- id_aficionado_1 < id_aficionado_2 garantiza una sola conversación por par.
CREATE TABLE IF NOT EXISTS conversacion (
    id_conversacion  BIGINT AUTO_INCREMENT PRIMARY KEY,
    id_aficionado_1  BIGINT   NOT NULL,
    id_aficionado_2  BIGINT   NOT NULL,
    fecha_creacion   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT uq_conversacion_par UNIQUE (id_aficionado_1, id_aficionado_2),
    CONSTRAINT ck_conversacion_orden CHECK (id_aficionado_1 < id_aficionado_2),
    CONSTRAINT fk_conversacion_aficionado_1 FOREIGN KEY (id_aficionado_1)
        REFERENCES aficionado (id_aficionado) ON DELETE RESTRICT,
    CONSTRAINT fk_conversacion_aficionado_2 FOREIGN KEY (id_aficionado_2)
        REFERENCES aficionado (id_aficionado) ON DELETE RESTRICT
) ENGINE = InnoDB;

-- Historial de mensajes de texto (máximo 1000 caracteres, nunca vacíos).
CREATE TABLE IF NOT EXISTS mensaje (
    id_mensaje           BIGINT AUTO_INCREMENT PRIMARY KEY,
    id_conversacion      BIGINT       NOT NULL,
    id_aficionado_emisor BIGINT       NOT NULL,
    contenido            VARCHAR(1000) NOT NULL,
    fecha_envio          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    leido                TINYINT(1)   NOT NULL DEFAULT 0,

    CONSTRAINT ck_mensaje_contenido CHECK (CHAR_LENGTH(TRIM(contenido)) > 0),
    CONSTRAINT fk_mensaje_conversacion FOREIGN KEY (id_conversacion)
        REFERENCES conversacion (id_conversacion) ON DELETE CASCADE,
    CONSTRAINT fk_mensaje_emisor FOREIGN KEY (id_aficionado_emisor)
        REFERENCES aficionado (id_aficionado) ON DELETE RESTRICT,
    INDEX idx_mensaje_conversacion_id (id_conversacion, id_mensaje)
) ENGINE = InnoDB;
