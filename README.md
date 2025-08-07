# EpubPress Web App

A web application for creating lightweight EPUB ebooks from web articles. Images are excluded to keep file sizes small.

## Features

- ✅ Text-only content for smaller file sizes
- ✅ Clean formatting and typography  
- ✅ Direct article content (no table of contents)
- ✅ Compatible with all EPUB readers
- ❌ Images excluded to keep files lightweight

## Local Development

```bash
npm install
npm start
```

Visit `http://localhost:3004`

## Deploy to Render.com

### Option 1: Using GitHub (Recommended)

1. Push this code to a GitHub repository
2. Go to [Render.com](https://render.com) and sign up/login
3. Click "New +" → "Web Service"
4. Connect your GitHub repository
5. Use these settings:
   - **Name**: `epub-press-webapp` (or your choice)
   - **Environment**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Plan**: Free (or paid for better performance)
6. Click "Create Web Service"

### Option 2: Using render.yaml

1. Push this code to a GitHub repository (including the `render.yaml` file)
2. Go to Render.com → "New +" → "Blueprint"
3. Connect your repository
4. Render will automatically use the `render.yaml` configuration

### Option 3: Manual Upload

1. Zip this entire folder
2. Go to Render.com → "New +" → "Web Service"  
3. Choose "Deploy from Git" and upload your zip
4. Configure as described in Option 1

## Environment Variables

The app automatically handles:
- `PORT` - Set by Render automatically
- `NODE_ENV` - Set to "production" in deployment

## Production Features

- Automatic cleanup of old files (24 hours)
- Memory management for book storage
- Production-optimized error handling
- CORS enabled for cross-origin requests

## Usage

1. Enter article URLs you want to include
2. Fill in book details (title, author, description)
3. Click "Create Ebook"
4. Download the generated EPUB file

## Technical Details

- **Backend**: Node.js + Express
- **EPUB Generation**: epub-gen library
- **Content Extraction**: Cheerio + Axios
- **File Storage**: Temporary local storage with cleanup
- **Supported Formats**: EPUB only (optimized for size)

## Limitations

- Images are intentionally excluded to keep file sizes small
- Files are automatically deleted after 24 hours
- Free tier has limited resources (consider paid plan for heavy usage)