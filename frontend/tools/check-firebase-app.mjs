// Runs before `next build` (`prebuild`), on Vercel too, so a broken install stops the deployment.
// On 2026-12-22 the lockfile held two copies of `@firebase/app`: Auth registered with one, the app
// asked the other, and production showed "This page couldn't load". Nothing else notices it, because
// builds and tests without a Firebase configuration never reach that code.
import { deleteApp, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const app = initializeApp({ apiKey: "build-check", projectId: "build-check", appId: "1:1:web:1" }, "build-check");
try {
  getAuth(app);
} catch (error) {
  console.error(`Firebase Auth cannot start: ${error.message}`);
  console.error("Look for two copies with `npm ls @firebase/app`, then `npm update @firebase/app`.");
  process.exit(1);
}
await deleteApp(app);
