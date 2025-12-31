import type { SpatialIndex, GeoPoint, GeoQuery, SearchResult } from '../types';
import { haversineDistance } from '../utils/haversine';

/**
 * Brute force spatial index - checks every point.
 * This serves as the baseline for comparison.
 */
export class BruteForce implements SpatialIndex {
  private points: GeoPoint[] = [];

  name(): string {
    return 'Brute Force';
  }

  insert(point: GeoPoint): void {
    this.points.push(point);
  }

  search(query: GeoQuery): SearchResult {
    const startTime = performance.now();
    const candidates: GeoPoint[] = [];
    const results: GeoPoint[] = [];
    let distanceCalculations = 0;
    const steps: string[] = [];
    const calculations: Array<{ step: string; formula?: string; value?: string; explanation?: string }> = [];

    steps.push(`🔍 Starting search on ${this.points.length} points`);
    calculations.push({
      step: 'What We\'re Looking For',
      value: `Searching within ${(query.radiusMeters / 1000).toFixed(1)} km of the center point`,
      explanation: 'This algorithm doesn\'t use any smart tricks - it checks EVERY single point one by one'
    });

    // Brute force: check every point
    for (const point of this.points) {
      distanceCalculations++;
      const distance = haversineDistance(
        query.center.lat,
        query.center.lon,
        point.lat,
        point.lon
      );

      // In brute force, candidates and results are the same
      // (we do exact distance check immediately)
      if (distance <= query.radiusMeters) {
        candidates.push(point);
        results.push(point);
      }
    }

    const searchTime = performance.now() - startTime;
    steps.push(`✅ Checked all ${this.points.length} points`);
    steps.push(`🎯 Found ${results.length} points that match!`);

    calculations.push({
      step: 'How We Calculate Distance',
      value: `Used Earth's curve formula ${distanceCalculations} times`,
      explanation: 'We calculate the real distance on Earth\'s surface (not straight line) for each point'
    });

    calculations.push({
      step: 'Performance',
      value: `Checked ${distanceCalculations} points out of ${this.points.length} total`,
      explanation: `That's ${((distanceCalculations / this.points.length) * 100).toFixed(0)}% - we checked everything! No shortcuts here.`
    });

    return {
      candidates,
      results,
      visitedRegions: [], // No regions in brute force
      stats: {
        totalPoints: this.points.length,
        candidateCount: candidates.length,
        resultCount: results.length,
        pointsChecked: distanceCalculations, // In brute force, we check all points
      },
      details: {
        searchTimeMs: searchTime,
        distanceCalculations,
        algorithmSteps: steps,
        calculations,
      },
    };
  }

  clear(): void {
    this.points = [];
  }
}

