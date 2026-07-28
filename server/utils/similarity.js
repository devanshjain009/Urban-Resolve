// server/utils/similarity.js

const SYNONYMS = {
  "working": "functioning",
  "functional": "functioning",
  "operational": "functioning",
  "broken": "damaged",
  "potholes": "pothole",
  "lights": "light",
  "streets": "street",
  "leakage": "leak",
  "clogged": "blocked",
  "blocked": "blockage",
  "failure": "outage"
};

class SimpleTfIdf {
  constructor(documents = []) {
    this.documents = documents.map(d => this.tokenize(d));
    this.vocab = Array.from(new Set(this.documents.flat()));
    this.idf = {};
    const N = this.documents.length;
    this.vocab.forEach(term => {
      const df = this.documents.filter(doc => doc.includes(term)).length;
      this.idf[term] = Math.log((N + 1) / (df + 1)) + 1;
    });
  }

  tokenize(text) {
    if (!text) return [];
    
    // Lowercase & remove basic punctuation
    const clean = text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ');
    
    const words = clean.split(/\s+/).filter(w => w.length > 0);
    
    // Standardize synonyms
    const normalizedWords = words.map(w => SYNONYMS[w] || w);
    
    // Character 3-grams for substring overlap, typo tolerance, and word stems
    const ngrams = [];
    const compactedText = clean.replace(/\s+/g, '');
    for (let i = 0; i <= compactedText.length - 3; i++) {
      ngrams.push(compactedText.slice(i, i + 3));
    }

    return [...normalizedWords, ...ngrams];
  }

  vectorize(text) {
    const tokens = this.tokenize(text);
    const tf = {};
    tokens.forEach(t => {
      tf[t] = (tf[t] || 0) + 1;
    });

    const vector = new Array(this.vocab.length).fill(0);
    this.vocab.forEach((term, idx) => {
      if (tf[term]) {
        const idfVal = this.idf[term] || 0;
        vector[idx] = tf[term] * idfVal;
      }
    });
    return vector;
  }

  cosineSimilarity(vecA, vecB) {
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
      dotProduct += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }
}

/**
 * Calculates the Haversine distance in meters between two geocoordinates.
 */
function getDistanceInMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // Earth radius in meters
  const phi1 = lat1 * Math.PI / 180;
  const phi2 = lat2 * Math.PI / 180;
  const deltaPhi = (lat2 - lat1) * Math.PI / 180;
  const deltaLambda = (lon2 - lon1) * Math.PI / 180;

  const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
            Math.cos(phi1) * Math.cos(phi2) *
            Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

module.exports = {
  SimpleTfIdf,
  getDistanceInMeters
};
