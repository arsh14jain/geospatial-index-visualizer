import type { SpatialIndex, GeoPoint, GeoQuery } from './types';
import { BruteForce } from './indexes/BruteForce';
import { Geohash } from './indexes/Geohash';
import { Quadtree } from './indexes/Quadtree';
import { S2 } from './indexes/S2';
import { H3 } from './indexes/H3';
import { generateRandomPoints } from './data/generator';
import { MapVisualization } from './visualization/map';

class App {
  private indexes: Map<string, SpatialIndex> = new Map();
  private currentIndex: SpatialIndex | null = null;
  private allPoints: GeoPoint[] = [];
  private map: MapVisualization;
  private currentQuery: GeoQuery;

  constructor() {
    // Initialize map
    this.map = new MapVisualization('map');

    // Initialize indexes (lower precision for geohash to reduce regions)
    this.indexes.set('bruteforce', new BruteForce());
    this.indexes.set('geohash', new Geohash(5)); // Lower precision = fewer, larger cells
    this.indexes.set('quadtree', new Quadtree(undefined, 10));
    this.indexes.set('s2', new S2(15)); // S2 level 15
    this.indexes.set('h3', new H3(8)); // H3 resolution 8

    // Set default query
    const center = this.map.getCenter();
    this.currentQuery = {
      center,
      radiusMeters: 2000,
    };

    // Generate initial dataset (optimized for performance)
    this.generateDataset(10000);

    // Setup UI controls
    this.setupControls();

    // Initial query
    this.runQuery();
  }

  private generateDataset(count: number): void {
    // Generate points around Bangalore, India
    this.allPoints = generateRandomPoints(count, {
      minLat: 12.8,
      maxLat: 13.1,
      minLon: 77.4,
      maxLon: 77.8,
    });

    // Insert points into all indexes
    this.indexes.forEach((index) => {
      // Clear existing points
      if ('clear' in index && typeof index.clear === 'function') {
        (index as any).clear();
      }
      this.allPoints.forEach((point) => index.insert(point));
    });

    // Update map
    this.map.setAllPoints(this.allPoints);
  }

  private setupControls(): void {
    // Index selector
    const indexSelector = document.getElementById('indexSelector') as HTMLSelectElement;
    indexSelector.innerHTML = '';
    this.indexes.forEach((index, key) => {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = index.name();
      indexSelector.appendChild(option);
    });
    indexSelector.value = 'bruteforce';
    this.currentIndex = this.indexes.get('bruteforce')!;

    indexSelector.addEventListener('change', (e) => {
      const selected = (e.target as HTMLSelectElement).value;
      this.currentIndex = this.indexes.get(selected)!;
      this.updateAlgorithmInfo();
      this.runQuery();
    });

    // Initial algorithm info
    this.updateAlgorithmInfo();

    // Radius slider
    const radiusSlider = document.getElementById('radiusSlider') as HTMLInputElement;
    const radiusValue = document.getElementById('radiusValue')!;

    radiusSlider.addEventListener('input', (e) => {
      const radius = parseInt((e.target as HTMLInputElement).value);
      const km = (radius / 1000).toFixed(1);
      radiusValue.textContent = `${km} km`;
      this.currentQuery.radiusMeters = radius;
      this.runQuery();
    });
    
    // Set initial value
    radiusValue.textContent = '2.0 km';
    this.currentQuery.radiusMeters = 2000;

    // Map click handler
    this.map.onMapClick((lat, lon) => {
      this.currentQuery.center = { lat, lon };
      this.runQuery();
    });
  }

  private runQuery(): void {
    if (!this.currentIndex) return;

    const result = this.currentIndex.search(this.currentQuery);

    // Update visualization
    this.map.setQuery(this.currentQuery);
    this.map.setSearchResult(result);

    // Update statistics
    this.updateStats(result);
    
    // Update query details
    this.updateQueryDetails(result);
  }

  private updateStats(result: any): void {
    document.getElementById('statTotalPoints')!.textContent = result.stats.totalPoints.toLocaleString();
    
    // For brute force, show points checked; for others, show candidates
    const pointsChecked = result.stats.pointsChecked;
    if (pointsChecked !== undefined) {
      // Brute force: show that we checked all points
      document.getElementById('statCandidates')!.textContent = `${result.stats.candidateCount.toLocaleString()} (checked ${pointsChecked.toLocaleString()})`;
    } else {
      // Other algorithms: show candidates
      document.getElementById('statCandidates')!.textContent = result.stats.candidateCount.toLocaleString();
    }
    
    document.getElementById('statResults')!.textContent = result.stats.resultCount.toLocaleString();
    
    // Update query time
    const queryTime = result.details?.searchTimeMs || 0;
    document.getElementById('statQueryTime')!.textContent = `${queryTime.toFixed(1)} ms`;
  }

  private updateAlgorithmInfo(): void {
    if (!this.currentIndex) return;

    const nameEl = document.getElementById('algorithmName')!;
    const descEl = document.getElementById('algorithmDescription')!;
    const explanationBox = document.getElementById('algorithmExplanation')!;
    const stepsEl = document.getElementById('explanationSteps')!;
    
    const indexKey = Array.from(this.indexes.entries()).find(([_, idx]) => idx === this.currentIndex)?.[0];

    const descriptions: Record<string, string> = {
      bruteforce: 'Checks every point sequentially using distance calculations. No spatial optimization.',
      geohash: 'Uses a fixed-precision grid system. Points are hashed into cells, search expands to neighboring cells.',
      quadtree: 'Recursively subdivides space into quadrants. Adapts to point density automatically.',
      s2: 'Google S2: Hierarchical sphere decomposition. Uses optimal cell covering for efficient queries.',
      h3: 'Uber H3: Hexagonal hierarchical indexing. Uses k-ring expansion for uniform neighbor queries.',
    };

    const explanations: Record<string, string[]> = {
      bruteforce: [
        'Iterate through all points in the dataset',
        'For each point, calculate Haversine distance to query center',
        'Haversine formula accounts for Earth\'s curvature',
        'If distance ≤ radius, add point to results',
        'Time complexity: O(n) where n = total points',
        'No spatial indexing - every point must be checked'
      ],
      geohash: [
        'Encode query center location into geohash string',
        'Geohash divides space into rectangular cells',
        'Each cell has a unique hash code (base32 encoding)',
        'Find all cells that intersect with query radius',
        'Retrieve all points from intersecting cells (broad phase)',
        'Filter candidates using exact Haversine distance (narrow phase)',
        'False positives occur when cell boundaries extend beyond radius'
      ],
      quadtree: [
        'Start traversal at root node (entire map bounds)',
        'Check if node bounding box intersects query circle',
        'If no intersection, prune entire subtree (skip all children)',
        'If node is a leaf, add all its points to candidates',
        'If node has children, recursively check each quadrant',
        'Only visit nodes that might contain results',
        'Adaptive: dense regions have deeper tree levels',
        'Time complexity: O(log n + k) average case'
      ],
      s2: [
        'S2 divides the sphere into hierarchical cells (levels 0-30)',
        'Each cell has a unique 64-bit integer ID',
        'Find the S2 cell containing the query center',
        'Compute optimal covering cells for the query region',
        'Covering algorithm minimizes number of cells needed',
        'Retrieve all points from covering cells (broad phase)',
        'Filter candidates using exact Haversine distance (narrow phase)',
        'Time complexity: O(log n + k) with optimal cell covering'
      ],
      h3: [
        'H3 divides the sphere into hexagonal cells (resolutions 0-15)',
        'Each hexagon has a unique 64-bit integer ID',
        'Find the H3 hexagon containing the query center',
        'Compute k-ring: all hexagons within k steps from center',
        'K-ring includes center hex plus all neighbors recursively',
        'Retrieve all points from k-ring hexagons (broad phase)',
        'Filter candidates using exact Haversine distance (narrow phase)',
        'Hexagons have uniform distance to all 6 neighbors (better than squares)'
      ],
    };

    nameEl.textContent = this.currentIndex.name();
    descEl.textContent = descriptions[indexKey || ''] || 'Select an algorithm to see how it works.';
    
    if (indexKey && explanations[indexKey]) {
      stepsEl.innerHTML = explanations[indexKey].map(step => `<li>${step}</li>`).join('');
      explanationBox.style.display = 'block';
    } else {
      explanationBox.style.display = 'none';
    }

    // Update facts and documentation
    this.updateFactsAndDocs(indexKey);
  }

  private updateFactsAndDocs(indexKey: string | undefined): void {
    const factsBox = document.getElementById('factsBox')!;
    const factsList = document.getElementById('factsList')!;
    const docsLink = document.getElementById('docsLink')!;

    const facts: Record<string, string[]> = {
      bruteforce: [
        'Brute force is the baseline - all other algorithms must beat it to be useful',
        'Used in production for datasets with < 1000 points where indexing overhead isn\'t worth it',
        'No memory overhead - just stores points in a simple array',
        'Predictable performance: always O(n) regardless of data distribution',
        'Used as a fallback when spatial indexes fail or for validation'
      ],
      geohash: [
        'Originally developed by Gustavo Niemeyer in 2008',
        'Used by Twitter, Foursquare, and many location-based services',
        'Geohash strings can be used as database keys for easy sharding',
        'Neighboring locations have similar geohash prefixes (useful for clustering)',
        'Fixed grid means some cells may be much larger near the poles',
        'Base32 encoding makes geohashes URL-friendly and human-readable'
      ],
      quadtree: [
        'Invented in 1974 by Raphael Finkel and Jon Bentley',
        'Widely used in computer graphics for collision detection',
        'Adaptive structure means it automatically adjusts to data density',
        'Can handle non-uniform point distributions better than fixed grids',
        'Used in game engines (Unity, Unreal) for spatial queries',
        'Memory efficient: only subdivides where points actually exist'
      ],
      s2: [
        'Developed by Google for Google Maps and Google Earth',
        'Handles the entire sphere (not just flat maps) - accounts for Earth\'s curvature',
        'Used by Uber, Airbnb, and other major location services',
        '64-bit cell IDs can represent locations with centimeter precision',
        'Optimal covering algorithm minimizes number of cells needed',
        '30 hierarchical levels from ~8000km (level 0) to ~1cm (level 30)',
        'Open source library used by thousands of companies worldwide'
      ],
      h3: [
        'Developed by Uber in 2017 for ride-sharing and logistics',
        'Uses hexagons instead of squares - better spatial properties',
        'Each hexagon has exactly 6 neighbors at uniform distance',
        'No edge cases at boundaries (unlike square grids)',
        'Used by Uber, Lyft, DoorDash, and many logistics companies',
        '15 resolution levels from ~110km (res 0) to ~0.5m (res 15)',
        'K-ring algorithm makes neighbor queries very efficient',
        'Open source - one of the most popular geospatial libraries'
      ],
    };

    const docs: Record<string, { url: string; text: string }> = {
      bruteforce: {
        url: 'https://en.wikipedia.org/wiki/Brute-force_search',
        text: 'Learn more about brute force algorithms'
      },
      geohash: {
        url: 'https://en.wikipedia.org/wiki/Geohash',
        text: 'Read Geohash documentation'
      },
      quadtree: {
        url: 'https://en.wikipedia.org/wiki/Quadtree',
        text: 'Explore Quadtree algorithms'
      },
      s2: {
        url: 'https://s2geometry.io/',
        text: 'Visit S2 Geometry Library'
      },
      h3: {
        url: 'https://h3geo.org/',
        text: 'Explore H3 Documentation'
      },
    };

    if (indexKey && facts[indexKey]) {
      factsList.innerHTML = facts[indexKey].map(fact => `<li>${fact}</li>`).join('');
      if (docs[indexKey]) {
        docsLink.innerHTML = `<a href="${docs[indexKey].url}" target="_blank" rel="noopener noreferrer">📚 ${docs[indexKey].text} →</a>`;
      }
      factsBox.style.display = 'block';
    } else {
      factsBox.style.display = 'none';
    }
  }

  private updateQueryDetails(result: any): void {
    if (!result.details) return;

    const queryBox = document.getElementById('queryBox')!;
    const queryContent = document.getElementById('queryContent')!;
    const indexKey = Array.from(this.indexes.entries()).find(([_, idx]) => idx === this.currentIndex)?.[0];

    let queries: string[] = [];

    if (indexKey === 'bruteforce') {
      queries = [
        '<div class="query-section">',
        '<div class="query-section-title">// Brute Force Query Execution</div>',
        `<div class="query-line comment">// Query: radius=${(this.currentQuery.radiusMeters / 1000).toFixed(1)}km, center=(${this.currentQuery.center.lat.toFixed(4)}, ${this.currentQuery.center.lon.toFixed(4)})</div>`,
        '<div class="query-line code">for (point in allPoints) {</div>',
        '<div class="query-line code" style="padding-left: 20px;">distance = haversine(query.center, point)</div>',
        '<div class="query-line code" style="padding-left: 20px;">if (distance <= radius) {</div>',
        '<div class="query-line code" style="padding-left: 40px;">results.add(point)</div>',
        '<div class="query-line code" style="padding-left: 20px;">}</div>',
        '<div class="query-line code">}</div>',
        `<div class="query-line result">// Checked ${result.details.distanceCalculations} points</div>`,
        `<div class="query-line result">// Found ${result.stats.resultCount} results</div>`,
        '</div>'
      ];
    } else if (indexKey === 'geohash') {
      const cellsChecked = result.visitedRegions.length;
      queries = [
        '<div class="query-section">',
        '<div class="query-section-title">// Geohash Query Execution</div>',
        `<div class="query-line comment">// Query: radius=${(this.currentQuery.radiusMeters / 1000).toFixed(1)}km, center=(${this.currentQuery.center.lat.toFixed(4)}, ${this.currentQuery.center.lon.toFixed(4)})</div>`,
        '<div class="query-line code">centerHash = encode(query.center.lat, query.center.lon)</div>',
        '<div class="query-line code">neighborCells = getNeighboringHashes(centerHash, radius)</div>',
        '<div class="query-line code">candidates = []</div>',
        '<div class="query-line code">for (cell in neighborCells) {</div>',
        '<div class="query-line code" style="padding-left: 20px;">candidates.addAll(buckets[cell])</div>',
        '<div class="query-line code">}</div>',
        '<div class="query-line code">// Narrow phase: exact distance filter</div>',
        '<div class="query-line code">results = filter(candidates, haversine <= radius)</div>',
        `<div class="query-line result">// Checked ${cellsChecked} cells</div>`,
        `<div class="query-line result">// Found ${result.stats.candidateCount} candidates, ${result.stats.resultCount} final results</div>`,
        '</div>'
      ];
    } else if (indexKey === 'quadtree') {
      const nodesVisited = result.visitedRegions.length;
      queries = [
        '<div class="query-section">',
        '<div class="query-section-title">// Quadtree Query Execution</div>',
        `<div class="query-line comment">// Query: radius=${(this.currentQuery.radiusMeters / 1000).toFixed(1)}km, center=(${this.currentQuery.center.lat.toFixed(4)}, ${this.currentQuery.center.lon.toFixed(4)})</div>`,
        '<div class="query-line code">function searchNode(node, query) {</div>',
        '<div class="query-line code" style="padding-left: 20px;">if (!intersects(node.bounds, query.circle)) {</div>',
        '<div class="query-line code" style="padding-left: 40px;">return  // Prune: skip entire subtree</div>',
        '<div class="query-line code" style="padding-left: 20px;">}</div>',
        '<div class="query-line code" style="padding-left: 20px;">if (node.isLeaf) {</div>',
        '<div class="query-line code" style="padding-left: 40px;">candidates.addAll(node.points)</div>',
        '<div class="query-line code" style="padding-left: 20px;">} else {</div>',
        '<div class="query-line code" style="padding-left: 40px;">for (child in node.children) {</div>',
        '<div class="query-line code" style="padding-left: 60px;">searchNode(child, query)  // Recursive</div>',
        '<div class="query-line code" style="padding-left: 40px;">}</div>',
        '<div class="query-line code" style="padding-left: 20px;">}</div>',
        '<div class="query-line code">}</div>',
        '<div class="query-line code">results = filter(candidates, haversine <= radius)</div>',
        `<div class="query-line result">// Visited ${nodesVisited} nodes</div>`,
        `<div class="query-line result">// Found ${result.stats.candidateCount} candidates, ${result.stats.resultCount} final results</div>`,
        '</div>'
      ];
    } else if (indexKey === 's2') {
      const cellsChecked = result.visitedRegions.length;
      queries = [
        '<div class="query-section">',
        '<div class="query-section-title">// S2 Query Execution</div>',
        `<div class="query-line comment">// Query: radius=${(this.currentQuery.radiusMeters / 1000).toFixed(1)}km, center=(${this.currentQuery.center.lat.toFixed(4)}, ${this.currentQuery.center.lon.toFixed(4)})</div>`,
        '<div class="query-line code">centerCell = S2CellId.fromLatLng(query.center)</div>',
        '<div class="query-line code">region = S2Cap.fromCenterAngle(query.center, radius)</div>',
        '<div class="query-line code">covering = regionCovering.getCovering(region, level)</div>',
        '<div class="query-line code">candidates = []</div>',
        '<div class="query-line code">for (cellId in covering) {</div>',
        '<div class="query-line code" style="padding-left: 20px;">candidates.addAll(buckets[cellId])</div>',
        '<div class="query-line code">}</div>',
        '<div class="query-line code">// Narrow phase: exact distance filter</div>',
        '<div class="query-line code">results = filter(candidates, haversine <= radius)</div>',
        `<div class="query-line result">// Checked ${cellsChecked} covering cells</div>`,
        `<div class="query-line result">// Found ${result.stats.candidateCount} candidates, ${result.stats.resultCount} final results</div>`,
        '</div>'
      ];
    } else if (indexKey === 'h3') {
      const hexagonsChecked = result.visitedRegions.length;
      queries = [
        '<div class="query-section">',
        '<div class="query-section-title">// H3 Query Execution</div>',
        `<div class="query-line comment">// Query: radius=${(this.currentQuery.radiusMeters / 1000).toFixed(1)}km, center=(${this.currentQuery.center.lat.toFixed(4)}, ${this.currentQuery.center.lon.toFixed(4)})</div>`,
        '<div class="query-line code">centerHex = h3.geoToH3(query.center.lat, query.center.lon, resolution)</div>',
        '<div class="query-line code">k = estimateK(radius, resolution)</div>',
        '<div class="query-line code">kRing = h3.kRing(centerHex, k)</div>',
        '<div class="query-line code">candidates = []</div>',
        '<div class="query-line code">for (hexId in kRing) {</div>',
        '<div class="query-line code" style="padding-left: 20px;">candidates.addAll(buckets[hexId])</div>',
        '<div class="query-line code">}</div>',
        '<div class="query-line code">// Narrow phase: exact distance filter</div>',
        '<div class="query-line code">results = filter(candidates, haversine <= radius)</div>',
        `<div class="query-line result">// Checked ${hexagonsChecked} hexagons in k-ring</div>`,
        `<div class="query-line result">// Found ${result.stats.candidateCount} candidates, ${result.stats.resultCount} final results</div>`,
        '</div>'
      ];
    }

    if (queries.length > 0) {
      queryContent.innerHTML = queries.join('\n');
      queryBox.style.display = 'block';
    } else {
      queryBox.style.display = 'none';
    }
  }

  private updateDetailedBreakdown(result: any): void {
    // Removed - keeping it simple like the reference design
  }
}

// Initialize app when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    new App();
  });
} else {
  new App();
}

