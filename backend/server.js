// server.js 

const express = require('express');
const cors = require('cors');
const axios = require('axios');
const fs = require('fs').promises;
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// News API Configuration
const NEWS_API_KEY = process.env.NEWS_API_KEY || 'f92eecf709684f9eafa94b3e3fd47934';
const NEWS_API_BASE_URL = 'https://newsapi.org/v2';

// Data storage paths
const DATA_DIR = path.join(__dirname, 'data');
const BOOKMARKS_FILE = path.join(DATA_DIR, 'bookmarks.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
const INTERESTS_FILE = path.join(DATA_DIR, 'interests.json');

// Initialize data directory
async function initDataDir() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    
    const files = [
      { path: BOOKMARKS_FILE, data: [] },
      { path: HISTORY_FILE, data: [] },
      { path: INTERESTS_FILE, data: ['technology', 'business'] }
    ];

    for (const file of files) {
      try {
        await fs.access(file.path);
      } catch {
        await fs.writeFile(file.path, JSON.stringify(file.data));
      }
    }
  } catch (error) {
    console.error('Error initializing data directory:', error);
  }
}

initDataDir();

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'News API Backend is running' });
});

// Get personalized feed based on interests
app.get('/api/news/feed', async (req, res) => {
  try {
    const data = await fs.readFile(INTERESTS_FILE, 'utf8');
    const interests = JSON.parse(data);
    
    if (interests.length === 0) {
      return res.json({ success: true, articles: [], totalResults: 0 });
    }

    // Fetch news for each interest
    const allArticles = [];
    
    for (const interest of interests.slice(0, 3)) {
      try {
        const response = await axios.get(`${NEWS_API_BASE_URL}/everything`, {
          params: {
            q: interest,
            apiKey: NEWS_API_KEY,
            language: 'en',
            sortBy: 'publishedAt',
            pageSize: 10
          }
        });
        
        if (response.data.articles) {
          allArticles.push(...response.data.articles.map(article => ({
            ...article,
            category: interest
          })));
        }
      } catch (err) {
        console.error(`Error fetching ${interest}:`, err.message);
      }
    }

    // Sort by date and remove duplicates
    const uniqueArticles = Array.from(
      new Map(allArticles.map(a => [a.url, a])).values()
    ).sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

    res.json({
      success: true,
      articles: uniqueArticles.slice(0, 20),
      totalResults: uniqueArticles.length
    });

  } catch (error) {
    console.error('Error fetching feed:', error.message);
    res.status(500).json({ success: false, error: 'Failed to fetch feed' });
  }
});

// Get trending news
app.get('/api/news/trending', async (req, res) => {
  try {
    const response = await axios.get(`${NEWS_API_BASE_URL}/top-headlines`, {
      params: {
        apiKey: NEWS_API_KEY,
        language: 'en',
        pageSize: 15,
        country: 'us'
      }
    });

    res.json({
      success: true,
      articles: response.data.articles,
      totalResults: response.data.totalResults
    });
  } catch (error) {
    console.error('Error fetching trending:', error.message);
    res.status(500).json({ success: false, error: 'Failed to fetch trending' });
  }
});

// Search news
app.get('/api/news/search', async (req, res) => {
  try {
    const { 
      keyword, 
      source, 
      language = 'en', 
      dateFrom, 
      dateTo,
      page = 1,
      pageSize = 12 
    } = req.query;

    const params = {
      apiKey: NEWS_API_KEY,
      language,
      page,
      pageSize,
      sortBy: 'publishedAt'
    };

    if (keyword) params.q = keyword;
    if (source) params.domains = source;
    if (dateFrom) params.from = dateFrom;
    if (dateTo) params.to = dateTo;

    const response = await axios.get(`${NEWS_API_BASE_URL}/everything`, {
      params
    });

    if (keyword) {
      await saveSearchHistory(keyword, language);
    }

    res.json({
      success: true,
      totalResults: response.data.totalResults,
      articles: response.data.articles,
      page: parseInt(page),
      pageSize: parseInt(pageSize)
    });

  } catch (error) {
    console.error('Error fetching news:', error.message);
    
    if (error.response) {
      res.status(error.response.status).json({
        success: false,
        error: error.response.data.message || 'Failed to fetch news'
      });
    } else {
      res.status(500).json({
        success: false,
        error: 'Internal server error'
      });
    }
  }
});

// Get headlines by category
app.get('/api/news/headlines', async (req, res) => {
  try {
    const { 
      category = 'general',
      country = 'us', 
      language = 'en',
      page = 1,
      pageSize = 12 
    } = req.query;

    const params = {
      apiKey: NEWS_API_KEY,
      country,
      language,
      page,
      pageSize,
      category
    };

    const response = await axios.get(`${NEWS_API_BASE_URL}/top-headlines`, {
      params
    });

    res.json({
      success: true,
      totalResults: response.data.totalResults,
      articles: response.data.articles,
      page: parseInt(page),
      pageSize: parseInt(pageSize)
    });

  } catch (error) {
    console.error('Error fetching headlines:', error.message);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch headlines'
    });
  }
});

// Get news sources
app.get('/api/news/sources', async (req, res) => {
  try {
    const { language, country, category } = req.query;

    const params = {
      apiKey: NEWS_API_KEY
    };

    if (language) params.language = language;
    if (country) params.country = country;
    if (category) params.category = category;

    const response = await axios.get(`${NEWS_API_BASE_URL}/sources`, {
      params
    });

    res.json({
      success: true,
      sources: response.data.sources
    });

  } catch (error) {
    console.error('Error fetching sources:', error.message);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch sources'
    });
  }
});

// Interests management
app.get('/api/interests', async (req, res) => {
  try {
    const data = await fs.readFile(INTERESTS_FILE, 'utf8');
    const interests = JSON.parse(data);
    res.json({ success: true, interests });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to load interests' });
  }
});

app.post('/api/interests', async (req, res) => {
  try {
    const { interests } = req.body;
    await fs.writeFile(INTERESTS_FILE, JSON.stringify(interests, null, 2));
    res.json({ success: true, message: 'Interests updated' });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update interests' });
  }
});

// Bookmarks
app.get('/api/bookmarks', async (req, res) => {
  try {
    const data = await fs.readFile(BOOKMARKS_FILE, 'utf8');
    const bookmarks = JSON.parse(data);
    res.json({ success: true, bookmarks });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to load bookmarks' });
  }
});

app.post('/api/bookmarks', async (req, res) => {
  try {
    const article = req.body;
    const data = await fs.readFile(BOOKMARKS_FILE, 'utf8');
    const bookmarks = JSON.parse(data);
    
    const exists = bookmarks.find(b => b.url === article.url);
    if (exists) {
      return res.status(400).json({ success: false, error: 'Already bookmarked' });
    }
    
    article.bookmarkedAt = new Date().toISOString();
    bookmarks.unshift(article);
    
    await fs.writeFile(BOOKMARKS_FILE, JSON.stringify(bookmarks, null, 2));
    res.json({ success: true, message: 'Bookmark added' });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to add bookmark' });
  }
});

app.delete('/api/bookmarks/:url', async (req, res) => {
  try {
    const url = decodeURIComponent(req.params.url);
    const data = await fs.readFile(BOOKMARKS_FILE, 'utf8');
    let bookmarks = JSON.parse(data);
    
    bookmarks = bookmarks.filter(b => b.url !== url);
    
    await fs.writeFile(BOOKMARKS_FILE, JSON.stringify(bookmarks, null, 2));
    res.json({ success: true, message: 'Bookmark removed' });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to remove bookmark' });
  }
});

// Search history
async function saveSearchHistory(keyword, language) {
  try {
    const data = await fs.readFile(HISTORY_FILE, 'utf8');
    let history = JSON.parse(data);
    
    history = history.filter(h => h.keyword.toLowerCase() !== keyword.toLowerCase());
    
    history.unshift({
      keyword,
      language,
      timestamp: new Date().toISOString()
    });
    
    history = history.slice(0, 50);
    
    await fs.writeFile(HISTORY_FILE, JSON.stringify(history, null, 2));
  } catch (error) {
    console.error('Error saving search history:', error);
  }
}

app.get('/api/history', async (req, res) => {
  try {
    const data = await fs.readFile(HISTORY_FILE, 'utf8');
    const history = JSON.parse(data);
    res.json({ success: true, history });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to load history' });
  }
});

app.delete('/api/history', async (req, res) => {
  try {
    await fs.writeFile(HISTORY_FILE, JSON.stringify([]));
    res.json({ success: true, message: 'History cleared' });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to clear history' });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 News API Backend running on http://localhost:${PORT}`);
  console.log(`📰 Health check: http://localhost:${PORT}/api/health`);
  console.log(`✨ Features: Feed, Trending, Interests, Bookmarks, Advanced Search`);
});

module.exports = app;