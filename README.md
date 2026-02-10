# Step Counter (Expo / React Native)

This repository contains a simple step counter mobile app built with **Expo** and **React Native (TypeScript)**. It reads accelerometer data via `expo-sensors` and performs a lightweight step-detection algorithm.

## Project structure

- `step-counter/` - the Expo application
- `*.pdf`, `*.pptx` - project report / presentation files

## Prerequisites

- Node.js (LTS recommended)
- npm (comes with Node)
- Expo CLI (optional; `npx expo` is fine)

## Install

```bash
cd step-counter
npm install
```

## Run

```bash
cd step-counter
npm run start
```

Then choose one:

- Press `a` for Android
- Press `i` for iOS (macOS required)
- Press `w` for Web

## Notes

- `node_modules/` is intentionally not committed.
- If you generate native folders (`ios/`, `android/`), they are ignored by default in this repo.
