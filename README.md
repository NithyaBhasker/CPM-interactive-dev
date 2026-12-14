# Contrastive Poincaré Maps: interactive viewer

A browser viewer for Contrastive Poincaré Maps (CPM) embeddings of single-cell data, in the Poincaré
disk (2D) or ball (3D). Click any cell to move it to the centre. The move is an isometry of hyperbolic
space: the distances between cells stay the same and only the viewpoint changes. Cells near the centre
are shown at the highest resolution, so centring a cell shows the hierarchy around it.

**Open the viewer:** https://nithyabhasker.github.io/CPM-interactive-dev/

## Datasets

| Dataset | Cells | Colour by |
|---|---|---|
| Synthetic binary tree, depth 5 | 6,300 | branch, tree level |
| Synthetic binary tree, depth 3 | 1,500 | branch, tree level |
| Mouse haematopoiesis (Paul et al. 2015) | 2,730 | cell type, diffusion pseudotime, 8 marker genes |
| Mouse gastrulation atlas (Pijuan-Sala et al. 2019) | 108,857 | lineage group, cell type, stage, 26 marker genes |

- The 3D models use the same settings as the 2D models, except for the dimension.
- The gastrulation models were trained on all 116,312 cells. The 7,455 cells labelled
  `mixed_gastrulation`, which have no single stage, are not shown.
- Gene values are log-normalised. Continuous colour scales are clipped to the 1st to 99th percentile.

## Using the viewer

- **Centre:** each map opens as trained. Black rings mark suggested root cells. Click a ring, its
  button, or any other cell to centre it. "Original view" returns to the map as trained.
- **3D:** drag to rotate, scroll to zoom.
- **Boundary spread:** many cells lie close to the boundary. The slider draws each cell in the same
  direction but at radius `tanh(d / 2k)`, where `d` is its hyperbolic distance to the centre and `k` the
  slider value. The order by distance from the centre is kept. Only the drawing changes; the distances
  shown on hover and the centring use the true coordinates.

To bring cell `p` to the centre, every cell `x` is mapped to `(−p) ⊕ x`, where `⊕` is Möbius addition.

## Run it locally

```bash
python3 -m http.server 8000      # from the repository root
# open http://localhost:8000
```

The page must be served over HTTP, because browsers block modules and data loaded from `file://`.
[three.js](https://threejs.org) is loaded from a CDN. Nothing has to be built.

## Files

```
index.html              page layout and styles
js/hyperbolic.js        Poincaré-ball maths: Möbius addition, geodesics, distances
js/viewer.js            drawing and interaction
js/colours.js           colour scales
data/                   one JSON file per dataset, one per marker gene, and manifest.json
tests/                  open /tests/test_hyperbolic.html; it should end with "ALL PASSED"
```
