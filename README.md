# KRSS Browser Extension

[中文文档](README.zh-CN.md) | [English Documentation](README.md)

## Introduction
KRSS is a lightweight browser extension created to simplify RSS subscription management. Provides a minimal, usable RSS reading experience directly in your browser side panel. Supports OPML import/export, read/unread status marking, and more.

## Features
- 📰 Read RSS feeds in browser side panel
- 📋 Import/export OPML format
- ✅ Read/unread status marking
- 🔄 Automatic feed refresh
- 🌐 Multi-language support (English/Chinese)
- 💾 Local storage for subscription data

## Installation
1. Open Chrome/Edge browser
2. Go to extensions page (chrome://extensions/ or edge://extensions/)
3. Enable "Developer mode"
4. Click "Load unpacked extension"
5. Select the `extension` folder in the project root

## Usage
1. Click the extension icon in toolbar to open side panel
2. Click "Add Feed" to input RSS feed URL
3. Or click "Import OPML" to batch import subscriptions
4. Click article titles to read content (automatically marked as read)
5. Use right-click menu to mark as unread or open in new tab

## Screenshots

![Extension Icon](docs/images/1.png) *Toolbar icon*

![Side Panel Interface](docs/images/2.png) *Side panel with RSS feeds*

![Article Reading View](docs/images/3.png) *Article content view*

## Project Structure
```
krss/
├── extension/           # Extension core files
│   ├── _locales/       # Localization files
│   │   ├── en/         # English language pack
│   │   └── zh_CN/      # Chinese language pack
│   ├── background/     # Background service
│   ├── icons/          # Extension icons
│   ├── lib/           # Utility libraries
│   │   ├── feed-parser.js    # RSS parsing
│   │   ├── i18n.js           # Internationalization
│   │   ├── opml-parser.js    # OPML parsing
│   │   └── storage.js        # Storage management
│   └── sidepanel/      # Side panel interface
├── hn-popular-blogs-2025.opml  # Example OPML file
├── README.md           # English documentation
└── README.zh-CN.md     # Chinese documentation
```

## Development Notes
This is a Chrome extension based on Manifest V3, developed with modern JavaScript.

## License
MIT License