<div align="center">

<img src=".github/logo.png" alt="Logo de Maquina" width="168" />

# Maquina

**Tu escritorio de trabajo en una sola app: terminal, pizarrón infinito, navegador y un equipo de agentes de IA.**

[![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat-square&logo=windows&logoColor=white)](#-descargar)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-backend-000000?style=flat-square&logo=rust&logoColor=white)](src-tauri)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](src)
[![Versión](https://img.shields.io/github/v/release/JCMB-ME/maquina?style=flat-square&label=versión&color=8b5cf6)](https://github.com/JCMB-ME/maquina/releases/latest)

[**⬇ Descargar instalador**](https://github.com/JCMB-ME/maquina/releases/latest/download/Instalar-Maquina.exe) &nbsp;·&nbsp;
[**⬇ Descargar portable**](https://github.com/JCMB-ME/maquina/releases/latest/download/Maquina.exe) &nbsp;·&nbsp;
[Todas las versiones](https://github.com/JCMB-ME/maquina/releases)

</div>

---

## ✦ Qué es

Maquina reúne en una ventana lo que normalmente vive repartido en diez: terminales que no se cierran, un pizarrón
donde organizar el trabajo, un navegador, Git, notas y agentes de IA que trabajan contigo. El backend está escrito
en **Rust** (Tauri 2) y la interfaz en **React 19 + TypeScript**, así que es ligera y arranca rápido.

## ✦ Lo que trae

<table>
<tr>
<td width="50%" valign="top">

### 🖥️ Terminal
- Pestañas y paneles divididos con PowerShell, CMD, Git Bash, WSL y SSH.
- Las sesiones viven en un proceso aparte: **cambiar de vista o cerrar la ventana no mata tus procesos**.
- Bloques de comandos, búsqueda en el historial (`Ctrl+R`), arreglo con IA y avisos de errores.
- Imágenes en la terminal (protocolo gráfico Kitty) y pegado de imágenes.
- Centro de agentes: lanza Claude Code, Codex, Gemini, OpenCode y más; turnos con deshacer, reanudar sesiones y un worktree por agente.

</td>
<td width="50%" valign="top">

### 🧩 Espacios
- **Pizarrón infinito** con zoom y conexiones, o **mosaico** automático, con el mismo contenido.
- Widgets de terminal, navegador, notas, diagramas (Mermaid), editor y más.
- Apps de Android dentro del espacio (vía scrcpy) y apps de Linux (AppImage, .deb, .rpm…) a través de WSL.
- Plantillas de espacio y vistas que se recuerdan.

</td>
</tr>
<tr>
<td valign="top">

### 🤖 Bots y equipo de agentes
- Bots con avatar 3D animado que reaccionan a lo que haces.
- Un **equipo** de agentes persistentes, cada uno con rol, instrucciones, modelo, permisos y memoria propios.
- **Marketplace** propio en español: bots listos para usar, habilidades e integraciones MCP.
- Conexión con apps de mensajería para hablar con tus bots desde fuera.

</td>
<td valign="top">

### 📁 Proyecto y Git
- Panel lateral con árbol de archivos en vivo, editor CodeMirror y búsqueda.
- Git completo: stage, commits, ramas, diffs con color, historial y worktrees.
- **Bóveda** con bloqueo propio para inicios de sesión, códigos 2FA, claves de API y notas.

</td>
</tr>
<tr>
<td valign="top">

### 🎙️ Voz
- Dictado **sin conexión** (Hex, Whisper u ONNX) con atajo global.
- Conversaciones habladas con los agentes.
- Diccionario personalizado y modo comando para la terminal.

</td>
<td valign="top">

### 🎬 Y además
- Grabador de pantalla con editor: zoom automático, cursor suavizado, recortes y exportación a MP4 o GIF.
- Isla dinámica en el escritorio para dictar, grabar, capturar o poner un temporizador.
- «Liberar memoria»: limpiador de RAM con modo juego y avisos de fugas.
- Anillos de uso de IA, varios estilos de interfaz (incluido uno tipo TUI) y temas de color.
- Interfaz en español, inglés y chino.

</td>
</tr>
</table>

## ⬇ Descargar

Ve a la [última versión](https://github.com/JCMB-ME/maquina/releases/latest) y elige uno:

| Archivo | Para qué |
| --- | --- |
| **`Instalar-Maquina.exe`** | Instalador con la interfaz de Maquina: eliges la carpeta, crea los accesos directos y la entrada para desinstalar. Si Maquina ya está abierta, la actualiza. |
| **`Maquina.exe`** | Versión portable: un solo archivo, sin instalar nada. Ponlo donde quieras y ábrelo. |

**Requisitos:** Windows 10 u 11 de 64 bits con WebView2 (ya viene en Windows 11).

> [!NOTE]
> Los ejecutables no están firmados, así que Windows SmartScreen puede avisarte la primera vez.
> Pulsa **Más información → Ejecutar de todas formas**.

## 🛠️ Compilar desde el código

**Necesitas:** [Node.js](https://nodejs.org) 20 o superior, [pnpm](https://pnpm.io), [Rust](https://rustup.rs) estable,
las *Build Tools* de C++ de Visual Studio y [CMake](https://cmake.org). Para el dictado por voz hace falta además
`libclang` (`pnpm setup:voice` lo instala dentro del proyecto) o LLVM con `LIBCLANG_PATH` definido.

```bash
# Dependencias
pnpm install

# Abrir la app en modo desarrollo
pnpm tauri dev

# Compilar la app
pnpm tauri build

# Generar los dos ejecutables (portable + instalador) en release/
pnpm release:portable
```

## 🗂️ Estructura

```
src/            Interfaz (React 19 + TypeScript + Tailwind)
src-tauri/      Backend en Rust: terminales, Git, voz, agentes, navegador, sistema
public/         Recursos estáticos, iconos y catálogo del marketplace
marketplace/    Fuente del catálogo del marketplace (se compila con scripts/)
installer/      El instalador «Instalar Maquina» (su propia app Tauri)
scripts/        Herramientas de compilación
linux/          Archivo .desktop y script de integración para Linux
```

## 🔒 Seguridad

- Cada comando de Rust está declarado y solo se concede a la ventana principal: las páginas del navegador integrado no pueden llamarlos.
- CSP estricta en producción.
- Las claves de API se guardan en los ajustes de la app, nunca dentro de los espacios de trabajo.
- La bóveda tiene su propio PIN o contraseña, separado del resto de la app.

---

<div align="center">
<sub>Hecho con Rust, React y muchas terminales abiertas.</sub>
</div>
