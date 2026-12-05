# QR Studio

Create and scan QR codes on Android. Turn text, links, Wi-Fi, contacts, payments and more into a
code, and let the receiver get exactly what you typed. Works offline, with an optional PIN lock.

**Website and download:** https://qr-studio-six-flame.vercel.app

<p>
  <img src="website/screenshots/home.webp" alt="Home screen" width="200">
  <img src="website/screenshots/create.webp" alt="Creating a PIN locked code" width="200">
  <img src="website/screenshots/code.webp" alt="A finished QR code" width="200">
  <img src="website/screenshots/result.webp" alt="A scanned contact" width="200">
</p>

## Features

**Create**

- 15 content types: text, link, number, phone, SMS, email, WhatsApp, Wi-Fi, contact, address,
  location, calendar event, password, UPI payment and social profile
- Lock a code with a 4-digit PIN, for any of the 15 content types
- Barcodes: EAN-13, EAN-8, UPC-A, Code 128, Code 39, ITF, Codabar, Data Matrix, PDF417 and Aztec
- Batch mode: up to 100 codes at once
- Share text or a link into the app from any other app

**Design and export**

- Dot and corner shapes, colours, colour fade, caption, centre logo and damage protection
- Every design is read back to check that it still scans
- Save as PNG, share, print or save as PDF, export SVG, or copy the content

**Scan**

- Camera with torch, zoom and tap to focus, or a saved picture or screenshot
- Matching actions for each type, such as open link, add contact, join Wi-Fi or pay
- Passwords stay hidden until you choose to show them

**More**

- History with search, favourites, rename and undo
- Passwords and Wi-Fi codes are kept out of history unless you turn that on
- Light and dark theme, a built-in guide and a Scan shortcut on the app icon
- No ads, no account and no internet permission

## Install

Download the app from the [website](https://qr-studio-six-flame.vercel.app) on an Android phone
(Android 6 or newer), open the file and tap **Install**. If asked, allow your browser to install
unknown apps.

## PIN locked codes

| | What the code holds | How it opens |
|---|---|---|
| Without a PIN | The content itself | Directly, with QR Studio or a phone camera |
| With a PIN | A link to the website with the encrypted content | In QR Studio, or on the website, after entering the PIN |

The website unlocks the content in the visitor's own browser. The encrypted part of the link comes
after `#`, so it is not sent to the web server.

## Built with

- Kotlin and Jetpack Compose (Material 3)
- CameraX for the scanner
- ZXing for creating and reading codes
- Room for history
- Plain HTML, CSS and JavaScript for the website

## Build from source

You need JDK 17 and the Android SDK (platform 35). Android Studio creates `local.properties` with
your SDK path when you open the project.

```powershell
.\gradlew.bat installDebug                # debug build onto a connected phone
.\gradlew.bat assembleRelease             # release APK
.\gradlew.bat testDebugUnitTest           # tests that run on the computer
.\gradlew.bat connectedDebugAndroidTest   # tests that run on a phone or emulator
```

On macOS or Linux use `./gradlew`.

### Release signing

Signing files are not part of this repository. To build a signed release, create your own key:

```powershell
keytool -genkeypair -keystore my-release.jks -storetype PKCS12 -alias qrstudio -keyalg RSA -keysize 2048 -validity 10000
```

Then add `keystore.properties` in the project folder:

```properties
storeFile=my-release.jks
storePassword=your-password
keyAlias=qrstudio
keyPassword=your-password
```

Both files are listed in `.gitignore`. Keep a private backup: updates of an installed app must be
signed with the same key.

## Website

The `website` folder is a static site with the home page, a free QR maker (`make.html`), the app
download and the unlock page.
On Vercel, import this repository with **Framework Preset** `Other` and **Root Directory**
`website`. No build command is needed.

The website address is set in `gradle.properties`:

```properties
qrstudio.site=https://qr-studio-six-flame.vercel.app
```

PIN locked codes contain this address, so keep it unchanged. If you run your own copy, set your own
address before building.

### Publish a new version

1. Raise `versionCode` and `versionName` in `app/build.gradle.kts`.
2. Run `powershell -ExecutionPolicy Bypass -File .\publish-website.ps1`. It builds the signed app
   and copies it into the website.
3. Commit and push, or upload the `website` folder to Vercel.

Detailed steps are in [DEPLOY-STEPS.md](DEPLOY-STEPS.md).

## Project structure

```
app/src/main/java/com/qrstudio/app/
  core/      forms, content formats, parser, PIN lock, code writer and reader, SVG
  render/    drawing styled codes
  scan/      camera and picture scanning
  data/      history and settings
  ui/        screens
  util/      save, share, print and actions on scanned content
app/src/test/          computer tests
app/src/androidTest/   phone and emulator tests
website/               home page, QR maker, download and unlock page
publish-website.ps1    builds the app and updates the website
```

When changing these pairs, keep them in step:

| App | Website | Shared format |
|---|---|---|
| `core/Protected.kt` | `website/assets/unlock.js` | PIN locked codes (older codes must keep opening) |
| `core/ContentParser.kt` | `website/assets/content.js` | Content types |
| `core/Forms.kt` | `website/assets/qr-forms.js` | Text inside codes made on the website (checked by `form-vectors.txt`) |

Locked code format `q1`: `<site>/#q1.<base64url(salt[16] | iv[12] | AES-256-GCM output)>`, with the
key from PBKDF2-HMAC-SHA256 (PIN, salt, 300,000 rounds, 32 bytes).

## Credits and copyright

Uses open-source libraries under the Apache License 2.0, including ZXing and the AndroidX
libraries. The website's QR maker uses qrcode-generator by Kazuhiko Arase (MIT License).

© 2026 Ajay Gangwar. All rights reserved.
