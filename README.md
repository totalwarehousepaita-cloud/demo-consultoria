# Diagnóstico Empresarial - Plataforma para Render

Versión V6 tipo plataforma profesional / mini CRM.

## Incluye

- `formulario.html`: formulario público para clientes con 184 preguntas, comentarios, evidencias y firma.
- `dueno.html`: panel privado profesional con KPIs, clientes, dashboard individual, respuestas, evidencias, plan de acción sugerido y notas internas.
- `server.js`: backend Node/Express.
- Base local SQLite para guardar diagnósticos.
- Subida de archivos mediante Multer.

## Variables de entorno en Render

Configura en **Environment**:

```env
OWNER_PASSWORD=05Team
JWT_SECRET=pon-una-clave-larga-secreta
NODE_ENV=production
```

## Render

- Runtime: Node
- Build Command: `npm install`
- Start Command: `npm start`

## Links finales

- Cliente: `https://TU-SERVICIO.onrender.com/formulario.html`
- Dueña: `https://TU-SERVICIO.onrender.com/dueno.html`

## Nota importante

En el plan gratuito de Render, los archivos subidos y la base SQLite pueden perderse si el servicio se reinicia o se redepliega. Para uso real con muchos clientes, el siguiente paso profesional es conectar PostgreSQL y almacenamiento externo para evidencias.
