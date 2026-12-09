# AR Computer Explorer

**Java 21 Backend + WebGL / Augmented Reality Computer Hardware Simulator**

Explore 10 internal PC subsystems in real-time 3D and AR, separate layers in Exploded View, assemble a complete ATX workstation step-by-step, practice multi-difficulty hardware quizzes, compare specifications, and export Blender-compatible Wavefront `.obj` models.

---

## Java 21 Backend & Desktop Architecture (`src/com/arcomputer/`)

- `com.arcomputer.Main` — Application launcher (`--server` for headless API + static hosting, or Desktop GUI + backend)
- `com.arcomputer.server.JavaWebServer` — Java 21 `HttpServer` serving static web assets and REST endpoints (`/api/health`, `/api/hardware`, `/api/auth/*`, `/api/progress/*`, `/api/game/state`)
- `com.arcomputer.model.HardwareComponent` — 10-subsystem hardware catalog record
- `com.arcomputer.engine3d.ObjModelLoader` — Wavefront `.obj` inspector & exporter
- `com.arcomputer.db.DatabaseManager` — SQLite JDBC + local state persistence
- `com.arcomputer.ui.ExplorerFrame` — Swing hardware workbench GUI

---

## Run with Java 21 Backend

### Windows
```bat
build.bat
run-server.bat
```
Or launch both the Swing Workbench and Java HTTP server:
```bat
run.bat
```

### Linux / macOS (JDK 21)
```bash
npm install && npm run build
mkdir -p bin data
find src/com -name "*.java" > sources.txt
javac -encoding UTF-8 -d bin @sources.txt
rm sources.txt
java -cp bin com.arcomputer.Main --server
```
Open `http://localhost:3000`.

### Docker (Java 21 Production Backend)
```bash
docker build -t ar-computer-explorer .
docker run -p 3000:3000 ar-computer-explorer
```

---

## Live Static Web Hosting (GitHub Pages)

1. Set the repository visibility to **Public** (**Settings → General → Danger Zone**).
2. Open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. On every push, `.github/workflows/deploy-pages.yml` builds and publishes the web app to GitHub Pages (with browser `localStorage` fallback when static-hosted).
