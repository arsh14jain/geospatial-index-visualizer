import type { GeoPoint, GeoQuery, SearchResult, Region, Bounds } from '../types';
import type { SpatialIndex } from '../types';
import { isWithinRadius } from '../utils/haversine';

/**
 * Quadtree-based spatial index.
 * Adaptively subdivides space based on point density.
 */
export class Quadtree implements SpatialIndex {
  private root: QuadNode;
  private allPoints: GeoPoint[] = [];
  private maxPointsPerNode: number;

  constructor(
    bounds: Bounds = {
      minLat: -90,
      minLon: -180,
      maxLat: 90,
      maxLon: 180,
    },
    maxPointsPerNode: number = 10
  ) {
    this.root = new QuadNode(bounds);
    this.maxPointsPerNode = maxPointsPerNode;
  }

  name(): string {
    return `Quadtree (max ${this.maxPointsPerNode} per node)`;
  }

  insert(point: GeoPoint): void {
    this.allPoints.push(point);
    this.insertIntoNode(this.root, point);
  }

  private insertIntoNode(node: QuadNode, point: GeoPoint): void {
    if (!this.contains(node.bounds, point)) {
      return;
    }

    if (node.isLeaf) {
      node.points.push(point);
      if (node.points.length > this.maxPointsPerNode) {
        this.subdivide(node);
      }
    } else {
      // Insert into appropriate child
      for (const child of node.children!) {
        this.insertIntoNode(child, point);
      }
    }
  }

  private subdivide(node: QuadNode): void {
    if (!node.isLeaf) return;

    const { minLat, minLon, maxLat, maxLon } = node.bounds;
    const midLat = (minLat + maxLat) / 2;
    const midLon = (minLon + maxLon) / 2;

    node.children = [
      new QuadNode({ minLat, minLon, maxLat: midLat, maxLon: midLon }), // SW
      new QuadNode({ minLat, minLon: midLon, maxLat: midLat, maxLon }), // SE
      new QuadNode({ minLat: midLat, minLon, maxLat, maxLon: midLon }), // NW
      new QuadNode({ minLat: midLat, minLon: midLon, maxLat, maxLon }), // NE
    ];

    // Redistribute points to children
    const pointsToRedistribute = node.points;
    node.points = [];
    node.isLeaf = false;

    for (const point of pointsToRedistribute) {
      for (const child of node.children) {
        this.insertIntoNode(child, point);
      }
    }
  }

  search(query: GeoQuery): SearchResult {
    const startTime = performance.now();
    const candidates: GeoPoint[] = [];
    const visitedRegions: Region[] = [];
    const steps: string[] = [];
    const calculations: Array<{ step: string; formula?: string; value?: string; explanation?: string }> = [];
    let distanceCalculations = 0;
    let nodesVisited = 0;

    steps.push(`🌳 Starting smart tree search (max ${this.maxPointsPerNode} points per box)`);
    
    calculations.push({
      step: 'The Tree Structure',
      value: `The map is divided into boxes that split into 4 smaller boxes`,
      explanation: `Areas with lots of points get split into smaller boxes. Empty areas stay as big boxes - super efficient!`
    });

    this.searchNode(this.root, query, candidates, visitedRegions, () => nodesVisited++);

    steps.push(`🔍 Checked ${nodesVisited} boxes in the tree`);
    steps.push(`📦 Found ${candidates.length} potential matches`);
    
    calculations.push({
      step: 'Step 1: Smart Box Selection',
      value: `Only checked ${nodesVisited} boxes that overlap with our search`,
      explanation: `We skip entire boxes that are too far away - no need to check points inside them!`
    });

    // Narrow phase: exact distance filtering
    const results = candidates.filter((point) => {
      distanceCalculations++;
      return isWithinRadius(query.center, point, query.radiusMeters);
    });

    const searchTime = performance.now() - startTime;
    steps.push(`✅ Verified distances - ${results.length} final matches!`);
    
    calculations.push({
      step: 'Step 2: Precise Distance Check',
      value: `Double-checked ${distanceCalculations} points with exact calculations`,
      explanation: `Some points were in the right boxes but just outside our radius - we filtered those out`
    });

    const falsePositives = candidates.length - results.length;
    calculations.push({
      step: 'Why This Is Fast',
      value: `Checked ${nodesVisited} boxes instead of all ${this.allPoints.length} points`,
      explanation: `That's ${((1 - nodesVisited / this.allPoints.length) * 100).toFixed(0)}% fewer checks! ${falsePositives > 0 ? `Only ${falsePositives} false positives.` : 'Perfect filtering!'} The tree adapts to where points actually are.`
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

  private searchNode(
    node: QuadNode,
    query: GeoQuery,
    candidates: GeoPoint[],
    visitedRegions: Region[],
    onVisit?: () => void
  ): void {
    // Check if node bounds intersect with query circle
    if (!this.intersectsCircle(node.bounds, query.center, query.radiusMeters)) {
      return;
    }

    if (onVisit) onVisit();

    // Track this node as visited
    visitedRegions.push({
      type: 'quadtree-node',
      bounds: { ...node.bounds },
    });

    if (node.isLeaf) {
      // Add all points from this leaf node as candidates
      candidates.push(...node.points);
    } else {
      // Recursively search children
      for (const child of node.children!) {
        this.searchNode(child, query, candidates, visitedRegions, onVisit);
      }
    }
  }

  private contains(bounds: Bounds, point: GeoPoint): boolean {
    return (
      point.lat >= bounds.minLat &&
      point.lat <= bounds.maxLat &&
      point.lon >= bounds.minLon &&
      point.lon <= bounds.maxLon
    );
  }

  /**
   * Check if a bounding box intersects with a circle.
   * Uses a simple approximation: check if any corner or center is within radius,
   * or if the circle center is within the expanded box.
   */
  private intersectsCircle(bounds: Bounds, center: { lat: number; lon: number }, radiusMeters: number): boolean {
    // Convert radius to approximate lat/lon degrees (rough approximation)
    const latRadius = radiusMeters / 111000; // ~111km per degree latitude
    const lonRadius = radiusMeters / (111000 * Math.cos(center.lat * Math.PI / 180));

    // Expand bounds by radius
    const expandedBounds: Bounds = {
      minLat: bounds.minLat - latRadius,
      minLon: bounds.minLon - lonRadius,
      maxLat: bounds.maxLat + latRadius,
      maxLon: bounds.maxLon + lonRadius,
    };

    // Check if center is in expanded bounds
    return (
      center.lat >= expandedBounds.minLat &&
      center.lat <= expandedBounds.maxLat &&
      center.lon >= expandedBounds.minLon &&
      center.lon <= expandedBounds.maxLon
    );
  }

  clear(): void {
    this.root = new QuadNode(this.root.bounds);
    this.allPoints = [];
  }
}

class QuadNode {
  bounds: Bounds;
  points: GeoPoint[] = [];
  children?: QuadNode[];
  isLeaf: boolean = true;

  constructor(bounds: Bounds) {
    this.bounds = bounds;
  }
}

