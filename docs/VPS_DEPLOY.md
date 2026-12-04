# Despliegue de CraftUServer en una VPS Linux (Ubuntu / Debian x64)

Esta guía explica cómo desplegar **CraftUServer** como panel web 24/7 en tu VPS usando **Docker Compose + Caddy (HTTPS automático)** y **playit.gg** para ocultar la IP real de tu VPS.

---

## Requisitos mínimos recomendados en la VPS
- **Sistema operativo:** Ubuntu 22.04/24.04 o Debian 12 (x64).
- **RAM:** mínimo 4 GB (recomendado 8 GB+ si vas a correr modpacks Forge/NeoForge o varios servidores).
- **Disco:** mínimo 25 GB SSD libres (mundos, backups y Java portable).

---

## 1. Conéctate por SSH a tu VPS

Desde PowerShell en tu PC Windows:

```powershell
ssh root@TU_IP_VPS
```

---

## 2. Instala Docker, Git y configura el Firewall (solo una vez)

```bash
apt update && apt install -y git ufw
curl -fsSL https://get.docker.com | sh
```

Configura el firewall dejando abiertos **únicamente** SSH (`22`) y el panel web (`80`/`443`):

```bash
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
```

> **Nota:** No hace falta abrir los puertos `25565` ni `19132` si usas **playit.gg**, ya que el agente crea una conexión saliente desde el contenedor y oculta la IP pública de tu VPS.

---

## 3. Clona el repositorio y configura `.env`

```bash
git clone https://github.com/Jair-Hdz/CraftDock.git craftuserver
cd craftuserver
cp .env.example .env
nano .env
```

Dentro de `.env`:
- **Si tienes dominio propio** (apunta un registro DNS `A` hacia la IP de tu VPS):
  ```env
  PANEL_SITE_ADDRESS=panel.tudominio.com
  ```
  Caddy generará y renovará el certificado **HTTPS Let's Encrypt automáticamente**.
- **Si aún no tienes dominio:**
  ```env
  PANEL_SITE_ADDRESS=:80
  ```
  Entrarás usando `http://TU_IP_VPS`.

Guarda en `nano` con `Ctrl+O`, `Enter` y sal con `Ctrl+X`.

---

## 4. Arranca CraftUServer en segundo plano

```bash
docker compose up -d --build
```

Verifica que ambos contenedores estén activos:

```bash
docker compose ps
docker compose logs -f craftuserver
```

*(Presiona `Ctrl+C` para salir de los logs; los contenedores siguen corriendo en segundo plano).*

---

## 5. Primer acceso y configuración desde el navegador

1. Abre tu navegador en `https://panel.tudominio.com` (o `http://TU_IP_VPS`).
2. Crea la **primera cuenta** (usuario y contraseña).
3. Entra a **Conexión Remota (playit.gg)**:
   - Haz clic en **Instalar agente playit.gg (Linux)**.
   - Haz clic en **Encender Agente**.
   - Abre el enlace **Vincular Cuenta Gratis** que aparece en pantalla y asocia tu cuenta gratuita de `playit.gg`.
   - Crea tu túnel Minecraft Java (`127.0.0.1:25565`) o Bedrock (`127.0.0.1:19132`) en `playit.gg/account/tunnels`.
   - La configuración se guarda automáticamente en `./data/playit/` y sobrevive a reinicios.
4. Entra a **Ajustes y Sistema → Cuentas con Acceso al Panel** para crear cuentas para tus amigos. Todos los usuarios con cuenta verán y administrarán los mismos servidores activos.

---

## 6. Comandos útiles de mantenimiento

### Actualizar CraftUServer a una nueva versión (sin perder mundos ni datos)
```bash
cd ~/craftuserver
git pull
docker compose up -d --build
```

### Detener de forma segura (guarda todos los mundos con `save-all` + `stop`)
```bash
docker compose down
```

### Respaldar toda tu VPS de CraftUServer
Toda la base de datos SQLite, mundos, backups, Java y llaves de `playit.gg` viven en `./data`:
```bash
tar -czf respaldo-craftuserver-$(date +%F).tar.gz data/
```
