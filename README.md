# Citas Gastronómicas — Mapa gastronómico compartido

Aplicación web para marcar lugares donde ir a comer, organizarlos por estado y categoría, compartir recomendaciones entre tu cuenta y la de tu pareja dentro de un grupo, y subir fotos de la comida.

---

## 1. Cómo abrirla localmente (sin instalar Node.js)

Ejecuta en PowerShell dentro de esta carpeta:

```powershell
powershell -ExecutionPolicy Bypass -File .\start-server.ps1
```

Luego abre `http://localhost:4173` en tu navegador.

---

## 2. Cómo activar login con Google y Usuario + Contraseña (Supabase)

Como GitHub Pages aloja sitios estáticos, el inicio de sesión, la base de datos y las fotos funcionan con **Supabase** (plan gratuito):

1. Crea un proyecto gratuito en [Supabase](https://supabase.com).
2. Ve a **SQL Editor**, pega todo el contenido de `supabase/schema.sql` y haz clic en **Run**.
3. Para permitir crear cuenta con **usuario y contraseña** al instante (sin esperar correo de confirmación):
   - Ve a **Authentication → Providers → Email** y desactiva **Confirm email**.
4. Para activar **Continuar con Google**:
   - En [Google Cloud Console](https://console.cloud.google.com/apis/credentials), crea un **OAuth 2.0 Client ID** (tipo *Web application*).
   - En *Authorized redirect URIs* pega la **Callback URL** que te muestra Supabase en **Authentication → Providers → Google** (`https://<tu-proyecto>.supabase.co/auth/v1/callback`).
   - Copia el **Client ID** y **Client Secret** de Google dentro de **Supabase → Authentication → Providers → Google** y actívalo.
5. En **Supabase → Project Settings → API**, copia tu **Project URL** y tu clave pública **anon key** y pégalos en `js/config.js`:

```js
export const APP_CONFIG = {
  SUPABASE_URL: 'https://tu-proyecto.supabase.co',
  SUPABASE_ANON_KEY: 'tu-clave-anon-publica',
};
```

---

## 3. Cómo hostearla gratis en GitHub Pages

1. Crea un repositorio público en GitHub (por ejemplo `citas-gastronomicas`) con rama principal `main`.
2. Sube **todos los archivos de esta carpeta** al repositorio:
   - **Sin instalar Git:** entra a tu repositorio en GitHub → **Add file → Upload files**, arrastra las carpetas (`assets`, `css`, `js`, `supabase`, `.github`) y los archivos (`index.html`, `.nojekyll`, `README.md`) y haz clic en **Commit changes**.
   - **Con Git (si lo tienes instalado):**
     ```bash
     git init -b main
     git add .
     git commit -m "Publicar Citas Gastronómicas"
     git remote add origin https://github.com/TU_USUARIO/citas-gastronomicas.git
     git push -u origin main
     ```
3. En tu repositorio de GitHub, ve a **Settings → Pages**:
   - En **Build and deployment → Source**, elige **GitHub Actions**.
   - En ~1 minuto quedará publicada en `https://TU_USUARIO.github.io/citas-gastronomicas/`.
4. **Paso clave para que funcione Google Login en GitHub Pages:**
   - Ve a **Supabase → Authentication → URL Configuration**.
   - En **Site URL**, coloca `https://TU_USUARIO.github.io/citas-gastronomicas/`.
   - En **Redirect URLs**, agrega:
     - `https://TU_USUARIO.github.io/citas-gastronomicas/`
     - `http://localhost:4173/`

¡Listo! Desde cualquier celular o PC, tú y tu pareja podrán entrar con **Google** o con su **usuario y contraseña**, y unirse al mismo grupo compartido con el código de invitación (`MESA-XXXX`).
