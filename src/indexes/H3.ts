import type { SpatialIndex, GeoPoint, GeoQuery, SearchResult, Region, Bounds } from '../types';
import { isWithinRadius } from '../utils/haversine';

/**
 * Uber H3-based spatial index.
 * Uses hexagonal hierarchical geospatial indexing system.
 * Simplified implementation for visualization purposes.
 */
export class H3 implements SpatialIndex {
  private buckets: Map<string, GeoPoint[]> = new Map();
  private resolution: number;
  private allPoints: GeoPoint[] = [];

  constructor(resolution: number = 8) {
    this.resolution = resolution;
  }

  name(): string {
    return `H3 (resolution ${this.resolution})`;
  }

  insert(point: GeoPoint): void {
    this.allPoints.push(point);
    const cellId = this.latLonToH3(point.lat, point.lon);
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

    steps.push(`⬡ Starting H3 search (resolution ${this.resolution})`);
    
    // Get center hexagon
    const centerCellId = this.latLonToH3(query.center.lat, query.center.lon);
    steps.push(`📍 Found center hexagon`);
    
    const hexSize = this.estimateHexSize(this.resolution);
    calculations.push({
      step: 'H3 Hexagonal System',
      value: `Each hexagon is about ${Math.round(hexSize / 1000)} km across`,
      explanation: `H3 uses hexagons instead of squares. Resolution ${this.resolution} determines hexagon size.`
    });

    // Get k-ring of hexagons (hexagons within k steps)
    const kRingCells = this.getKRing(centerCellId, query.radiusMeters, this.resolution);
    steps.push(`🔎 Checking ${kRingCells.length} hexagons in k-ring`);
    
    calculations.push({
      step: 'K-Ring Expansion',
      value: `H3 uses k-ring to find all hexagons within radius`,
      explanation: `K-ring includes center hex plus all neighbors within k steps. More efficient than checking all hexagons.`
    });

    // Collect candidates from k-ring hexagons
    let totalPointsInCells = 0;
    for (const cellId of kRingCells) {
      if (visitedCells.has(cellId)) continue;
      visitedCells.add(cellId);

      const points = this.buckets.get(cellId) || [];
      totalPointsInCells += points.length;
      candidates.push(...points);

      // Add region for this hexagon with center point for proper hexagon rendering
      const bounds = this.h3ToBounds(cellId);
      const centerLat = (bounds.minLat + bounds.maxLat) / 2;
      const centerLon = (bounds.minLon + bounds.maxLon) / 2;
      visitedRegions.push({
        type: 'hexagon',
        bounds,
        center: { lat: centerLat, lon: centerLon },
      });
    }

    steps.push(`📦 Found ${candidates.length} potential matches from ${visitedCells.size} hexagons`);
    calculations.push({
      step: 'Step 1: K-Ring Collection',
      value: `Found ${totalPointsInCells} points in ${visitedCells.size} hexagons`,
      explanation: `Hexagons have uniform neighbors - no edge cases like squares. Each hex has exactly 6 neighbors.`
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
      explanation: `Some points were in k-ring hexagons but outside radius - filtered those out`
    });

    const falsePositives = candidates.length - results.length;
    calculations.push({
      step: 'H3 Advantages',
      value: `Checked ${visitedCells.size} hexagons instead of ${this.allPoints.length} points`,
      explanation: `Hexagons provide better coverage than squares. ${falsePositives > 0 ? `Only ${falsePositives} false positives.` : 'Perfect filtering!'} Uniform distance to all neighbors.`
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
   * Convert lat/lon to H3 cell ID (simplified implementation).
   * In production, you'd use the actual H3 library.
   */
  private latLonToH3(lat: number, lon: number): string {
    // Simplified H3-like encoding using a hexagonal grid approximation
    // Real H3 uses a complex hierarchical system with base cells and resolutions
    const normalizedLat = (lat + 90) / 180;
    const normalizedLon = (lon + 180) / 360;
    
    // Create a hierarchical hex ID based on resolution
    // This is a simplified approximation for visualization
    let cellId = '';
    let minLat = -90;
    let maxLat = 90;
    let minLon = -180;
    let maxLon = 180;

    for (let i = 0; i < this.resolution; i++) {
      const midLat = (minLat + maxLat) / 2;
      const midLon = (minLon + maxLon) / 2;
      
      // Simplified hex-like subdivision (in reality H3 uses complex hex hierarchy)
      let cell = 0;
      if (lat >= midLat) cell += 3;
      if (lon >= midLon) cell += 1;
      if (Math.abs(lat - midLat) < Math.abs(lon - midLon)) cell += 1;
      
      cellId += cell.toString();
      
      // Adjust bounds (simplified - real H3 uses hex geometry)
      const latStep = (maxLat - minLat) / 2;
      const lonStep = (maxLon - minLon) / 2;
      
      if (lat >= midLat) minLat = midLat;
      else maxLat = midLat;
      
      if (lon >= midLon) minLon = midLon;
      else maxLon = midLon;
    }

    return `h3_${this.resolution}_${cellId}`;
  }

  /**
   * Convert H3 cell ID to bounding box (approximate as rectangle).
   */
  private h3ToBounds(cellId: string): Bounds {
    // Extract resolution and cell from simplified ID
    const parts = cellId.split('_');
    if (parts.length < 3) {
      return { minLat: -90, minLon: -180, maxLat: 90, maxLon: 180 };
    }
    
    const cell = parts[2];
    let minLat = -90;
    let maxLat = 90;
    let minLon = -180;
    let maxLon = 180;

    for (const char of cell) {
      const cellNum = parseInt(char);
      const midLat = (minLat + maxLat) / 2;
      const midLon = (minLon + maxLon) / 2;

      if (cellNum >= 3) minLat = midLat;
      else maxLat = midLat;

      if (cellNum % 2 === 1) minLon = midLon;
      else maxLon = midLon;
    }

    return { minLat, minLon, maxLat, maxLon };
  }

  /**
   * Get k-ring of hexagons (all hexagons within k steps from center).
   * Simplified version - real H3 has proper k-ring algorithm.
   */
  private getKRing(centerCellId: string, radiusMeters: number, resolution: number): string[] {
    const cells = new Set<string>([centerCellId]);
    
    // Estimate k based on radius
    const hexSize = this.estimateHexSize(resolution);
    const k = Math.ceil(radiusMeters / hexSize) + 1;
    
    // Get center bounds
    const centerBounds = this.h3ToBounds(centerCellId);
    const centerLat = (centerBounds.minLat + centerBounds.maxLat) / 2;
    const centerLon = (centerBounds.minLon + centerBounds.maxLon) / 2;
    
    // Convert radius to lat/lon degrees
    const latRadius = radiusMeters / 111000;
    const lonRadius = radiusMeters / (111000 * Math.cos(centerLat * Math.PI / 180));
    
    // Sample points in a hexagonal pattern around center
    const samplePoints: Array<{ lat: number; lon: number }> = [];
    
    // Add center
    samplePoints.push({ lat: centerLat, lon: centerLon });
    
    // Add points in hexagonal rings
    for (let ring = 1; ring <= k; ring++) {
      for (let i = 0; i < 6 * ring; i++) {
        const angle = (i * Math.PI * 2) / (6 * ring);
        const distance = ring * hexSize / 111000;
        samplePoints.push({
          lat: centerLat + distance * Math.cos(angle),
          lon: centerLon + distance * Math.sin(angle) / Math.cos(centerLat * Math.PI / 180),
        });
      }
    }
    
    // Get H3 cells for all sample points
    for (const point of samplePoints) {
      const cellId = this.latLonToH3(point.lat, point.lon);
      cells.add(cellId);
    }
    
    return Array.from(cells);
  }

  private estimateHexSize(resolution: number): number {
    // H3 hex size decreases with resolution
    // Resolution 0: ~110km, Resolution 8: ~460m, Resolution 15: ~0.5m
    return 110000 / Math.pow(2.5, resolution);
  }

  clear(): void {
    this.buckets.clear();
    this.allPoints = [];
  }
}

