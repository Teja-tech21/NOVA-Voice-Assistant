# NOVA — Voice Commitments & Payment Tracker

A React + Vite prototype for capturing work commitments by voice or text, reviewing extracted details, and tracking deadlines and payments.

## Features
- Voice capture using the browser Web Speech API when supported
- Text-based commitment extraction as a fallback
- Review and edit customer, work, amount, deadline, and payment details
- Track pending and collected payments
- Search, filter, and manage commitments
- Browser localStorage persistence
- Sample records for demonstration

## Requirements
- Node.js 18 or newer
- npm

## Run locally
```bash
npm install
npm run dev
```
Open the local URL printed by Vite.

## Create a production build
```bash
npm run build
npm run preview
```

## Important prototype notes
- Commitment extraction is implemented locally with pattern matching; this package does not currently call Gemini or another AI API.
- Voice capture depends on browser support for the Web Speech API and microphone permission. Text entry remains available as a fallback.
- Data is saved in the current browser's localStorage. It is not synchronized to a server or across devices.
- No real push notifications or automatic scheduled reminders are configured.
