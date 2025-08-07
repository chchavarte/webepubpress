const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const axios = require('axios');
const cheerio = require('cheerio');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs-extra');
const Epub = require('epub-gen');
const sanitizeHtml = require('sanitize-html');

const app = express();
const PORT = process.env.PORT || 3004;
const NODE_ENV = process.env.NODE_ENV || 'development';

// Create directories
const BOOKS_DIR = path.join(__dirname, 'generated-books');
fs.ensureDirSync(BOOKS_DIR);

// Clean up old files periodically (every hour)
if (NODE_ENV === 'production') {
    setInterval(() => {
        cleanupOldFiles();
    }, 60 * 60 * 1000); // 1 hour
}

// Middleware
app.use(cors());
app.use(bodyParser.json({ limit: '10mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static('public'));

// In-memory storage
const books = new Map();

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok', 
        timestamp: new Date().toISOString(),
        activeBooks: books.size,
        environment: NODE_ENV
    });
});

// Serve the main web app
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Create book
app.post('/api/v1/books', async (req, res) => {
    try {
        const { title, description, author, urls } = req.body;
        
        if (!title || !urls || !Array.isArray(urls) || urls.length === 0) {
            return res.status(400).json({ error: 'Title and at least one URL are required' });
        }

        const bookId = uuidv4();
        
        books.set(bookId, {
            id: bookId,
            title: title || 'Untitled Book',
            description: description || 'Created with EpubPress',
            author: author || 'EpubPress User',
            urls,
            status: 'processing',
            progress: 0,
            createdAt: new Date(),
            articles: []
        });

        // Start processing
        processBook(bookId);

        res.status(202).json({ id: bookId });
    } catch (error) {
        console.error('Error creating book:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Check status
app.get('/api/v1/books/:id/status', (req, res) => {
    const book = books.get(req.params.id);
    
    if (!book) {
        return res.status(404).json({ error: 'Book not found' });
    }

    const response = {
        progress: book.progress,
        message: getStatusMessage(book.status, book.progress)
    };

    if (book.status === 'completed') {
        res.status(200).json(response);
    } else if (book.status === 'error') {
        res.status(500).json({ ...response, error: book.error });
    } else {
        res.status(202).json(response);
    }
});

// Download book
app.get('/api/v1/books/:id/download', (req, res) => {
    const book = books.get(req.params.id);
    
    if (!book) {
        return res.status(404).json({ error: 'Book not found' });
    }

    if (book.status !== 'completed') {
        return res.status(400).json({ error: 'Book is not ready for download' });
    }

    const filename = `${book.title.replace(/[^a-z0-9\s]/gi, '').replace(/\s+/g, '_').toLowerCase()}.epub`;
    const filePath = path.join(BOOKS_DIR, `${book.id}.epub`);
    
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'Book file not found' });
    }
    
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/epub+zip');
    res.sendFile(filePath);
});

// Process book
async function processBook(bookId) {
    const book = books.get(bookId);
    if (!book) return;

    try {
        book.status = 'processing';
        book.progress = 10;

        // Process each URL
        for (let i = 0; i < book.urls.length; i++) {
            const url = book.urls[i];
            book.progress = 10 + (i / book.urls.length) * 80;
            
            try {
                const article = await extractArticle(url);
                book.articles.push(article);
            } catch (error) {
                console.error(`Error processing ${url}:`, error.message);
                book.articles.push({
                    url,
                    title: 'Failed to load',
                    content: `<p>Could not extract content from ${url}</p>`,
                    error: error.message
                });
            }

            await new Promise(resolve => setTimeout(resolve, 1000));
        }

        book.progress = 95;
        
        // Generate EPUB
        await generateEpubFile(book);
        
        book.status = 'completed';
        book.progress = 100;
        
    } catch (error) {
        console.error(`Error processing book ${bookId}:`, error);
        book.status = 'error';
        book.error = error.message;
    }
}

// Extract article content (NO IMAGES)
async function extractArticle(url) {
    try {
        const response = await axios.get(url, {
            timeout: 15000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; EpubPress/1.0)'
            }
        });

        const $ = cheerio.load(response.data);
        
        // REMOVE ALL IMAGES AND MEDIA to keep file size small
        $('img, picture, figure, video, audio, iframe, object, embed, script, style, nav, header, footer, aside, .advertisement, .ads, .social-share, .comments, .sidebar').remove();
        
        // Get title
        let title = $('h1').first().text().trim() || 
                   $('title').text().trim() || 
                   'Untitled Article';
        
        // Get content
        let content = '';
        const contentSelectors = [
            'article',
            '.post-content',
            '.entry-content', 
            '.content',
            '.post-body',
            'main',
            '.article-body'
        ];
        
        for (const selector of contentSelectors) {
            const element = $(selector);
            if (element.length && element.text().trim().length > 100) {
                content = element.html();
                break;
            }
        }
        
        if (!content) {
            content = $('body').html();
        }
        
        // Clean and sanitize content (NO IMAGES ALLOWED)
        content = sanitizeHtml(content, {
            allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'a'],
            allowedAttributes: {
                'a': ['href']
            },
            allowedSchemes: ['http', 'https']
        });
        
        // Clean title
        title = title.replace(/\s+/g, ' ').trim();
        if (title.length > 100) {
            title = title.substring(0, 97) + '...';
        }
        
        return {
            url,
            title,
            content,
            extractedAt: new Date()
        };
        
    } catch (error) {
        throw new Error(`Failed to extract article: ${error.message}`);
    }
}

// Generate EPUB file
async function generateEpubFile(book) {
    try {
        const filePath = path.join(BOOKS_DIR, `${book.id}.epub`);
        
        // Combine all articles into a single chapter to avoid TOC
        const combinedContent = book.articles.map((article, index) => `
            <h1>${article.title || `Article ${index + 1}`}</h1>
            <p><em>Source: <a href="${article.url}">${article.url}</a></em></p>
            <hr/>
            ${article.content || '<p>Content could not be extracted.</p>'}
            ${index < book.articles.length - 1 ? '<div style="page-break-before: always;"></div>' : ''}
        `).join('\n');

        const content = [{
            title: book.title,
            data: combinedContent
        }];

        const options = {
            title: book.title,
            author: book.author,
            description: book.description,
            publisher: 'EpubPress',
            content: content,
            css: `
                body { font-family: Georgia, serif; line-height: 1.6; margin: 0; padding: 20px; }
                h1, h2, h3, h4, h5, h6 { color: #333; margin-top: 1.5em; margin-bottom: 0.5em; }
                p { margin-bottom: 1em; text-align: justify; }
                blockquote { margin: 1em 0; padding-left: 1em; border-left: 3px solid #ccc; font-style: italic; }
                a { color: #0066cc; text-decoration: none; }
                hr { border: none; border-top: 1px solid #ccc; margin: 2em 0; }
                ul, ol { margin: 1em 0; padding-left: 2em; }
                li { margin-bottom: 0.5em; }
            `,
            verbose: false
        };

        await new Promise((resolve, reject) => {
            new Epub(options, filePath)
                .promise
                .then(() => {
                    console.log(`EPUB generated: ${filePath}`);
                    resolve();
                })
                .catch(reject);
        });

        return filePath;
        
    } catch (error) {
        console.error('Error generating EPUB:', error);
        throw new Error(`Failed to generate EPUB: ${error.message}`);
    }
}

function getStatusMessage(status, progress) {
    if (status === 'processing') {
        if (progress < 20) return 'Starting to process articles...';
        if (progress < 90) return 'Extracting content from web pages...';
        if (progress < 100) return 'Generating your ebook...';
    }
    if (status === 'completed') return 'Your ebook is ready!';
    if (status === 'error') return 'An error occurred while processing your book.';
    return 'Processing...';
}

// Cleanup function to remove old files and books
function cleanupOldFiles() {
    try {
        const now = Date.now();
        const maxAge = 24 * 60 * 60 * 1000; // 24 hours
        
        // Clean up old book records
        for (const [bookId, book] of books.entries()) {
            if (now - book.createdAt.getTime() > maxAge) {
                // Remove file if exists
                const filePath = path.join(BOOKS_DIR, `${bookId}.epub`);
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
                // Remove from memory
                books.delete(bookId);
            }
        }
        
        console.log(`Cleanup completed. Active books: ${books.size}`);
    } catch (error) {
        console.error('Error during cleanup:', error);
    }
}

app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 EpubPress Web App running on port ${PORT}`);
    console.log(`📚 Environment: ${NODE_ENV}`);
    console.log(`📚 Images are excluded to keep EPUB files small`);
});