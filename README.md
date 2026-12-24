# Rescue 1122: Rush Hour

A top-down arcade driving game set on the roads of Islamabad, Lahore and Karachi. Get your patient to hospital before their vitals run out, and use your siren to clear the traffic.

![Title screen and gameplay on a phone](docs/screenshots.jpg)

> **This is a fan-made game.** It is not an official app of Rescue 1122, the Edhi Foundation, KMC or any hospital, and it cannot call for help. In a real emergency in Pakistan, dial **1122** or **115**.

## Play

| Where | How |
| --- | --- |
| Browser (phone or computer) | [aamirsq.github.io/Gamz](https://aamirsq.github.io/Gamz/) |
| Android app | [Download rescue-1122.apk](https://github.com/aamirsq/Gamz/releases/latest/download/rescue-1122.apk) (Android 8 or newer) |

**Installing the APK:** open the downloaded file on your phone. Android will ask you to allow installs from your browser. Allow it, then tap **Install**.

The app works without internet. The browser version does too, after the first visit.

## What's in the game

- **7 levels, then endless mode.** Each run is longer and busier than the last.
- **3 cities.** Islamabad's wide avenues, Lahore's smoggy Canal Road, and rainy Karachi with half the road dug up.
- **4 vehicles.** Rescue 1122 van, air chopper, medical drone and the Edhi 115 Turbo.
- **A siren that matters.** Cars ahead of you move aside. Rickshaws and buses take their time.
- **Near misses pay.** Pass close to traffic without touching it to build a streak and earn cash.
- **Upgrades between levels.** Engine, siren, suspension and ICU gear.
- **16 hospitals** to choose from as your destination.

## Controls

| Action | Phone | Keyboard |
| --- | --- | --- |
| Steer | Left and right buttons | A / D or arrow keys |
| Speed up / brake | Automatic | W / S or arrow keys |
| Nitro | Hold the lightning button | Shift |
| Siren on/off | Siren button | Space |
| Pause | Pause button, or Android Back | P or Esc |
| Restart level | Restart button | R |
| Mute | Speaker button | M |

## Run it on your computer

You need [Bun](https://bun.sh).

```bash
git clone https://github.com/aamirsq/Gamz.git
cd Gamz
bun install
bun run dev
```

Then open http://localhost:3000. The game needs no API key or `.env` file.

| Command | What it does |
| --- | --- |
| `bun run dev` | Start the game locally |
| `bun run test` | Run the game-rule tests |
| `bun run lint` | Check the types |
| `bun run build` | Build the web version into `dist/` |
| `bun run android:sync` | Build the game and copy it into the Android project |
| `bun run android:open` | Open the project in Android Studio |

The two `android` commands also need Node 24 or newer. Building the APK yourself needs Android Studio and Java 21.

## How publishing works

Every push to `main` that changes the game runs [`release.yml`](.github/workflows/release.yml). It runs the tests, updates the web version, and adds a new APK to [Releases](https://github.com/aamirsq/Gamz/releases). Other branches only build and test.

**One-time setup:** in the repo, go to **Settings → Pages** and set **Source** to **GitHub Actions**.

### Signing

Android only updates an app if the new APK is signed with the same key as the old one. Until you add your own key, each build uses a temporary one, so players have to uninstall before updating and lose their best score.

1. Create a key. Keep the file and password safe, because they can't be replaced.

   ```bash
   keytool -genkeypair -v -keystore release.jks -storetype PKCS12 -alias rescue -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Turn the file into text: `base64 -w0 release.jks`. On Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\release.jks"))`
3. In **Settings → Secrets and variables → Actions**, add `KEYSTORE_BASE64` (that text), `KEYSTORE_PASSWORD`, and `KEY_ALIAS` (`rescue`).

Never commit the `.jks` file.

## Project layout

```
src/game/engine.ts    Game loop, traffic, collisions and drawing
src/game/rules.ts     Scoring, damage and upgrade maths (tested)
src/game/config.ts    Cities, levels, hospitals and vehicles
src/game/audio.ts     Siren, engine and effects, all made in code
src/components/       Menus, garage and on-screen controls
android/              Android app (Capacitor)
```

Built with React, TypeScript, Vite, Tailwind CSS, HTML canvas and Capacitor.
