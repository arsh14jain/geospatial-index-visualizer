import type { SpatialIndex, GeoPoint, GeoQuery, SearchResult, Region, Bounds } from '../types';
import { haversineDistance, isWithinRadius } from '../utils/haversine';

/**
 * Geohash-based spatial index.
 * Uses fixed precision geohashing to bucket points.
 */
export class Geohash implements SpatialIndex {
  private buckets: Map<string, GeoPoint[]> = new Map();
  private precision: number;
  private allPoints: GeoPoint[] = [];

  constructor(precision: number = 7) {
    this.precision = precision;
  }

  name(): string {
    return `Geohash (precision ${this.precision})`;
  }

  insert(point: GeoPoint): void {
    this.allPoints.push(point);
    const hash = this.encode(point.lat, point.lon);
    if (!this.buckets.has(hash)) {
      this.buckets.set(hash, []);
    }
    this.buckets.get(hash)!.push(point);
  }

  search(query: GeoQuery): SearchResult {
    const startTime = performance.now();
    const candidates: GeoPoint[] = [];
    const visitedRegions: Region[] = [];
    const visitedHashes = new Set<string>();
    const steps: string[] = [];
    const calculations: Array<{ step: string; formula?: string; value?: string; explanation?: string }> = [];
    let distanceCalculations = 0;

    steps.push(`🗺️ Dividing the map into a grid (${this.precision} levels deep)`);
    
    // Get center geohash
    const centerHash = this.encode(query.center.lat, query.center.lon);
    steps.push(`📍 Found the grid cell containing our search center`);
    
    const cellSize = this.estimateCellSize(this.precision);
    calculations.push({
      step: 'The Grid System',
      value: `Each cell is about ${Math.round(cellSize / 1000)} km wide`,
      explanation: `Think of it like dividing a map into squares - each square gets a unique code`
    });

    // Get neighboring hashes to search
    const hashesToSearch = this.getNeighboringHashes(centerHash, query);
    steps.push(`🔎 Checking ${hashesToSearch.length} nearby grid cells`);
    
    calculations.push({
      step: 'Smart Search Strategy',
      value: `Only checking cells that might contain results`,
      explanation: `Instead of checking every point, we only look in the cells that overlap with our search area`
    });

    // Collect candidates from all relevant geohash buckets
    let totalPointsInCells = 0;
    for (const hash of hashesToSearch) {
      if (visitedHashes.has(hash)) continue;
      visitedHashes.add(hash);

      const points = this.buckets.get(hash) || [];
      totalPointsInCells += points.length;
      candidates.push(...points);

      // Add region for this geohash
      const bounds = this.decodeBounds(hash);
      visitedRegions.push({
        type: 'rectangle',
        bounds,
      });
    }

    steps.push(`📦 Found ${candidates.length} potential matches from ${visitedHashes.size} cells`);
    calculations.push({
      step: 'Step 1: Quick Filter',
      value: `Found ${totalPointsInCells} points in ${visitedHashes.size} cells`,
      explanation: `Much faster than checking all ${this.allPoints.length} points! We only looked in relevant cells.`
    });

    // Narrow phase: exact distance filtering
    const results = candidates.filter((point) => {
      distanceCalculations++;
      return isWithinRadius(query.center, point, query.radiusMeters);
    });

    const searchTime = performance.now() - startTime;
    steps.push(`✅ Double-checked distances - ${results.length} final results!`);
    
    calculations.push({
      step: 'Step 2: Precise Check',
      value: `Verified ${distanceCalculations} points with exact distance calculation`,
      explanation: `Some points were in the right cells but just outside our radius - we filtered those out`
    });

    const falsePositives = candidates.length - results.length;
    calculations.push({
      step: 'How Much Faster?',
      value: `Checked ${visitedHashes.size} cells instead of ${this.allPoints.length} points`,
      explanation: `That's ${((1 - visitedHashes.size / this.allPoints.length) * 100).toFixed(0)}% fewer checks! ${falsePositives > 0 ? `Only ${falsePositives} false positives to filter out.` : 'Perfect filtering!'}`
    });

    return {
      candidates,
      results,
      visitedRegions,
      stats: {
        totalPoints: this.allPoints.length,
        candidateCount: candidates.length,
        resultCount: results.length,
      },
      details: {
        searchTimeMs: searchTime,
        distanceCalculations,
        algorithmSteps: steps,
        calculations,
      },
    };
  }

  /**
   * Encode lat/lon to geohash string.
   * Simplified geohash implementation for visualization purposes.
   */
  private encode(lat: number, lon: number): string {
    let hash = '';
    let minLat = -90;
    let maxLat = 90;
    let minLon = -180;
    let maxLon = 180;

    for (let i = 0; i < this.precision; i++) {
      let bit = 0;
      let ch = 0;

      // Process 5 bits per character
      for (let j = 0; j < 5; j++) {
        if (bit % 2 === 0) {
          // Even bit: longitude
          const midLon = (minLon + maxLon) / 2;
          if (lon >= midLon) {
            ch |= 1 << (4 - j);
            minLon = midLon;
          } else {
            maxLon = midLon;
          }
        } else {
          // Odd bit: latitude
          const midLat = (minLat + maxLat) / 2;
          if (lat >= midLat) {
            ch |= 1 << (4 - j);
            minLat = midLat;
          } else {
            maxLat = midLat;
          }
        }
        bit++;
      }

      hash += this.base32[ch];
    }

    return hash;
  }

  /**
   * Decode geohash to bounding box.
   */
  private decodeBounds(hash: string): Bounds {
    let minLat = -90;
    let maxLat = 90;
    let minLon = -180;
    let maxLon = 180;

    for (const char of hash) {
      const idx = this.base32.indexOf(char);
      if (idx === -1) continue;

      for (let j = 0; j < 5; j++) {
        const bit = (idx >> (4 - j)) & 1;
        if (j % 2 === 0) {
          // Longitude
          const midLon = (minLon + maxLon) / 2;
          if (bit) {
            minLon = midLon;
          } else {
            maxLon = midLon;
          }
        } else {
          // Latitude
          const midLat = (minLat + maxLat) / 2;
          if (bit) {
            minLat = midLat;
          } else {
            maxLat = midLat;
          }
        }
      }
    }

    return { minLat, minLon, maxLat, maxLon };
  }

  /**
   * Get neighboring geohashes that might contain points within radius.
   * Uses bounding box expansion with intersection checking to limit regions.
   */
  private getNeighboringHashes(centerHash: string, query: GeoQuery): string[] {
    const hashes = new Set<string>([centerHash]);
    const centerBounds = this.decodeBounds(centerHash);
    
    // Convert radius to approximate lat/lon degrees
    const latRadius = query.radiusMeters / 111000; // ~111km per degree latitude
    const lonRadius = query.radiusMeters / (111000 * Math.cos(query.center.lat * Math.PI / 180));

    // Create expanded bounding box for the query
    const queryBounds: Bounds = {
      minLat: query.center.lat - latRadius,
      maxLat: query.center.lat + latRadius,
      minLon: query.center.lon - lonRadius,
      maxLon: query.center.lon + lonRadius,
    };

    // Get cell dimensions
    const cellHeight = centerBounds.maxLat - centerBounds.minLat;
    const cellWidth = centerBounds.maxLon - centerBounds.minLon;

    // Calculate how many cells to check in each direction (with reasonable cap)
    const cellsLat = Math.min(Math.ceil((queryBounds.maxLat - queryBounds.minLat) / cellHeight) + 2, 10);
    const cellsLon = Math.min(Math.ceil((queryBounds.maxLon - queryBounds.minLon) / cellWidth) + 2, 10);

    const centerCellLat = Math.floor((query.center.lat - centerBounds.minLat) / cellHeight);
    const centerCellLon = Math.floor((query.center.lon - centerBounds.minLon) / cellWidth);

    // Expand from center cell, but only include cells that might intersect
    for (let latOffset = -cellsLat; latOffset <= cellsLat; latOffset++) {
      for (let lonOffset = -cellsLon; lonOffset <= cellsLon; lonOffset++) {
        const testLat = query.center.lat + latOffset * cellHeight;
        const testLon = query.center.lon + lonOffset * cellWidth;
        
        // Only include if within reasonable bounds
        if (testLat >= -90 && testLat <= 90 && testLon >= -180 && testLon <= 180) {
          const hash = this.encode(testLat, testLon);
          const hashBounds = this.decodeBounds(hash);
          
          // Check if cell bounds intersect with query bounds
          if (this.boundsIntersect(hashBounds, queryBounds)) {
            hashes.add(hash);
          }
        }
      }
    }

    return Array.from(hashes);
  }

  private boundsIntersect(bounds1: Bounds, bounds2: Bounds): boolean {
    return !(
      bounds1.maxLat < bounds2.minLat ||
      bounds1.minLat > bounds2.maxLat ||
      bounds1.maxLon < bounds2.minLon ||
      bounds1.minLon > bounds2.maxLon
    );
  }

  private estimateCellSize(precision: number): number {
    // Rough approximation: geohash cell size decreases with precision
    // Precision 1: ~5000km, Precision 7: ~150m
    return 5000000 / Math.pow(2, precision * 2.5);
  }

  private base32 = '0123456789bcdefghjkmnpqrstuvwxyz';

  clear(): void {
    this.buckets.clear();
    this.allPoints = [];
  }
}

