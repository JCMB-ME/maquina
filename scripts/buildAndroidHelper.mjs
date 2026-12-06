// Builds src-tauri/android-helper/maquina-apps.dex (Maquina's app/icon helper that runs inside Android).
// Needs the Android SDK (a platform and build-tools) and a JDK (Android Studio's jbr works). The .dex is committed,
// so this only has to run after changing Apps.java.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, renameSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "src-tauri", "android-helper");
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
const newest = (dir, filter = () => true) => readdirSync(dir).filter(filter).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).pop();
const platform = newest(join(sdk, "platforms"), (name) => /^android-\d+$/.test(name));
const tools = newest(join(sdk, "build-tools"));
const androidJar = join(sdk, "platforms", platform, "android.jar");
const javaHome = process.env.JAVA_HOME || "C:\Program Files\Android\Android Studio\jbr";
const javac = join(javaHome, "bin", process.platform === "win32" ? "javac.exe" : "javac");
const d8 = join(sdk, "build-tools", tools, process.platform === "win32" ? "d8.bat" : "d8");
if (!existsSync(androidJar) || !existsSync(javac) || !existsSync(d8)) throw new Error("Falta el SDK de Android o un JDK");

const classes = join(root, "build");
rmSync(classes, { recursive: true, force: true });
mkdirSync(classes, { recursive: true });
execFileSync(javac, ["--release", "8", "-cp", androidJar, "-d", classes, join(root, "src", "dev", "maquina", "android", "Apps.java")], { stdio: "inherit" });
const env = { ...process.env, JAVA_HOME: javaHome };
const classFiles = readdirSync(join(classes, "dev", "maquina", "android")).map((f) => join(classes, "dev", "maquina", "android", f));
execFileSync(d8, ["--release", "--min-api", "26", "--lib", androidJar, "--output", classes, ...classFiles], { stdio: "inherit", env, shell: process.platform === "win32" });
renameSync(join(classes, "classes.dex"), join(root, "maquina-apps.dex"));
rmSync(classes, { recursive: true, force: true });
console.log(`maquina-apps.dex listo (${platform}, build-tools ${tools})`);
