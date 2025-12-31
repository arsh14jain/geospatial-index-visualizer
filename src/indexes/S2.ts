import type { SpatialIndex, GeoPoint, GeoQuery, SearchResult, Region, Bounds } from '../types';
import { isWithinRadius } from '../utils/haversine';

/**
 * Google S2-based spatial index.
 * Uses hierarchical cell decomposition of the sphere.
 * Simplified implementation for visualization purposes.
 */
export class S2 implements SpatialIndex {
  private buckets: Map<string, GeoPoint[]> = new Map();
  private level: number;
  private allPoints: GeoPoint[] = [];

  constructor(level: number = 15) {
    this.level = level;
  }

  name(): string {
    return `S2 (level ${this.level})`;
  }

  insert(point: GeoPoint): void {
    this.allPoints.push(point);
    const cellId = this.latLonToCellId(point.lat, point.lon);
    if (!this.buckets.has(cellId)) {
      this.buckets.set(cellId, []);
    }
    this.buckets.get(cellId)!.push(point);
  }

  search(query: GeoQuery): SearchResult {
    const startTime = performance.now();
    const candidates: GeoPoint[] = [];
    const visitedRegions: Region[] = [];
    const visitedCells = new Set<string>();
    const steps: string[] = [];
    const calculations: Array<{ step: string; formula?: string; value?: string; explanation?: string }> = [];
    let distanceCalculations = 0;

    steps.push(`🌍 Starting S2 search (level ${this.level})`);
    
    // Get center cell
    const centerCellId = this.latLonToCellId(query.center.lat, query.center.lon);
    steps.push(`📍 Found center cell`);
    
    const cellSize = this.estimateCellSize(this.level);
    calculations.push({
      step: 'S2 Cell System',
      value: `Each cell is about ${Math.round(cellSize / 1000)} km wide`,
      explanation: `S2 divides the sphere into hierarchical cells. Level ${this.level} determines cell granularity.`
    });

    // Get covering cells for the query region
    const coveringCells = this.getCoveringCells(query, this.level);
    steps.push(`🔎 Checking ${coveringCells.length} covering cells`);
    
    calculations.push({
      step: 'Cell Covering',
      value: `S2 finds minimal set of cells covering query region`,
      explanation: `More efficient than checking all neighbors - uses optimal cell covering algorithm`
    });

    // Collect candidates from covering cells
    let totalPointsInCells = 0;
    for (const cellId of coveringCells) {
      if (visitedCells.has(cellId)) continue;
      visitedCells.add(cellId);

      const points = this.buckets.get(cellId) || [];
      totalPointsInCells += points.length;
      candidates.push(...points);

      // Add region for this cell
      const bounds = this.cellIdToBounds(cellId);
      visitedRegions.push({
        type: 'rectangle',
        bounds,
      });
    }

    steps.push(`📦 Found ${candidates.length} potential matches from ${visitedCells.size} cells`);
    calculations.push({
      step: 'Step 1: Cell Covering',
      value: `Found ${totalPointsInCells} points in ${visitedCells.size} cells`,
      explanation: `S2's covering algorithm minimizes the number of cells needed to cover the query region`
    });

    // Narrow phase: exact distance filtering
    const results = candidates.filter((point) => {
      distanceCalculations++;
      return isWithinRadius(query.center, point, query.radiusMeters);
    });

    const searchTime = performance.now() - startTime;
    steps.push(`✅ Filtered to ${results.length} final results`);
    
    calculations.push({
      step: 'Step 2: Precise Distance Check',
      value: `Verified ${distanceCalculations} points with exact calculations`,
      explanation: `Some points were in covering cells but outside radius - filtered those out`
    });

    const falsePositives = candidates.length - results.length;
    calculations.push({
      step: 'S2 Advantages',
      value: `Checked ${visitedCells.size} cells instead of ${this.allPoints.length} points`,
      explanation: `S2's hierarchical structure and optimal covering make it very efficient. ${falsePositives > 0 ? `Only ${falsePositives} false positives.` : 'Perfect filtering!'}`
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
   * Convert lat/lon to S2 cell ID (simplified implementation).
   * In production, you'd use the actual S2 library.
   */
  private latLonToCellId(lat: number, lon: number): string {
    // Simplified S2-like encoding: use a grid system similar to S2
    // This is a simplified version for visualization
    const normalizedLat = (lat + 90) / 180;
    const normalizedLon = (lon + 180) / 360;
    
    // Create a hierarchical cell ID based on level
    let cellId = '';
    let minLat = -90;
    let maxLat = 90;
    let minLon = -180;
    let maxLon = 180;

    for (let i = 0; i < this.level; i++) {
      const midLat = (minLat + maxLat) / 2;
      const midLon = (minLon + maxLon) / 2;
      
      let quadrant = 0;
      if (lat >= midLat) quadrant += 2;
      if (lon >= midLon) quadrant += 1;
      
      cellId += quadrant.toString();
      
      if (lat >= midLat) minLat = midLat;
      else maxLat = midLat;
      
      if (lon >= midLon) minLon = midLon;
      else maxLon = midLon;
    }

    return cellId;
  }

  /**
   * Convert cell ID back to bounding box.
   */
  private cellIdToBounds(cellId: string): Bounds {
    let minLat = -90;
    let maxLat = 90;
    let minLon = -180;
    let maxLon = 180;

    for (const char of cellId) {
      const quadrant = parseInt(char);
      const midLat = (minLat + maxLat) / 2;
      const midLon = (minLon + maxLon) / 2;

      if (quadrant >= 2) minLat = midLat;
      else maxLat = midLat;

      if (quadrant % 2 === 1) minLon = midLon;
      else maxLon = midLon;
    }

    return { minLat, minLon, maxLat, maxLon };
  }

  /**
   * Get covering cells for a query region.
   * Simplified version - in production S2 has an optimal covering algorithm.
   */
  private getCoveringCells(query: GeoQuery, level: number): string[] {
    const cells = new Set<string>();
    
    // Convert radius to approximate lat/lon degrees
    const latRadius = query.radiusMeters / 111000;
    const lonRadius = query.radiusMeters / (111000 * Math.cos(query.center.lat * Math.PI / 180));

    // Create bounding box for query
    const queryBounds: Bounds = {
      minLat: query.center.lat - latRadius,
      maxLat: query.center.lat + latRadius,
      minLon: query.center.lon - lonRadius,
      maxLon: query.center.lon + lonRadius,
    };

    // Sample points around the query region to find covering cells
    const samplePoints = [
      { lat: query.center.lat, lon: query.center.lon },
      { lat: queryBounds.minLat, lon: queryBounds.minLon },
      { lat: queryBounds.minLat, lon: queryBounds.maxLon },
      { lat: queryBounds.maxLat, lon: queryBounds.minLon },
      { lat: queryBounds.maxLat, lon: queryBounds.maxLon },
    ];

    // Add more sample points for better coverage
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI * 2) / 8;
      samplePoints.push({
        lat: query.center.lat + latRadius * Math.cos(angle),
        lon: query.center.lon + lonRadius * Math.sin(angle),
      });
    }

    // Get cells for all sample points
    for (const point of samplePoints) {
      const cellId = this.latLonToCellId(point.lat, point.lon);
      cells.add(cellId);
      
      // Also add parent cells at lower levels for better coverage
      for (let l = level - 1; l >= Math.max(0, level - 3); l--) {
        const parentCellId = cellId.substring(0, l);
        if (parentCellId) {
          cells.add(parentCellId);
        }
      }
    }

    // Expand to include neighboring cells
    const cellsArray = Array.from(cells);
    const expandedCells = new Set<string>(cellsArray);
    
    for (const cellId of cellsArray) {
      // Add cells at same level that might be neighbors
      // This is simplified - real S2 has proper neighbor calculation
      const bounds = this.cellIdToBounds(cellId);
      const cellSize = this.estimateCellSize(level);
      const latStep = (bounds.maxLat - bounds.minLat) * 1.5;
      const lonStep = (bounds.maxLon - bounds.minLon) * 1.5;

      for (let latOffset = -1; latOffset <= 1; latOffset++) {
        for (let lonOffset = -1; lonOffset <= 1; lonOffset++) {
          const testLat = (bounds.minLat + bounds.maxLat) / 2 + latOffset * latStep;
          const testLon = (bounds.minLon + bounds.maxLon) / 2 + lonOffset * lonStep;
          if (testLat >= -90 && testLat <= 90 && testLon >= -180 && testLon <= 180) {
            const neighborCellId = this.latLonToCellId(testLat, testLon);
            expandedCells.add(neighborCellId);
          }
        }
      }
    }

    return Array.from(expandedCells);
  }

  private estimateCellSize(level: number): number {
    // S2 cell size decreases with level
    // Level 0: ~8000km, Level 15: ~100m, Level 30: ~1cm
    return 8000000 / Math.pow(2, level);
  }

  clear(): void {
    this.buckets.clear();
    this.allPoints = [];
  }
}

