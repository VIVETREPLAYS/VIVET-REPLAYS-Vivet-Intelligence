#include "internal.h"

static void
segment_center(const struct hbr_stadium *st, const struct hbr_segment *s,
		hbr_vec *out)
{
	const struct hbr_vertex *v0 = &st->vertexes[s->v0];
	const struct hbr_vertex *v1 = &st->vertexes[s->v1];
	double tx = (v1->x - v0->x) * 0.5;
	double ty = (v1->y - v0->y) * 0.5;
	double rx = -ty;
	double ry = tx;
	out->x = v0->x + tx + rx * s->curve_dist;
	out->y = v0->y + ty + ry * s->curve_dist;
}

bool
hbr_segment_arc(const struct hbr_stadium *s, const struct hbr_segment *seg,
		double *out_cx, double *out_cy, double *out_radius)
{
	hbr_vec c;
	double dx, dy;
	if (seg->curve_dist != seg->curve_dist)
		return false;
	segment_center(s, seg, &c);
	dx = s->vertexes[seg->v0].x - c.x;
	dy = s->vertexes[seg->v0].y - c.y;
	*out_cx = c.x;
	*out_cy = c.y;
	*out_radius = sqrt(dx * dx + dy * dy);
	return true;
}

void
hbr_sim_update(struct hbr_game *g)
{
	struct hbr_disc *discs = g->discs;
	int n = g->n_discs;
	const struct hbr_stadium *st = &g->stadium;
	int i, j;

	for (i = 0; i < n; ++i) {
		struct hbr_disc *d = &discs[i];
		d->pos.x += d->speed.x;
		d->pos.y += d->speed.y;
		d->speed.x *= d->damping;
		d->speed.y *= d->damping;
	}

	for (i = 0; i < n; ++i) {
		struct hbr_disc *a = &discs[i];

		// vs disc
		for (j = i + 1; j < n; ++j) {
			struct hbr_disc *b = &discs[j];
			if ((b->c_mask & a->c_group) != 0 && (b->c_group & a->c_mask) != 0) {
				double dx = a->pos.x - b->pos.x;
				double dy = a->pos.y - b->pos.y;
				double r = b->radius + a->radius;
				double d2 = dx * dx + dy * dy;
				if (d2 > 0 && d2 <= r * r) {
					double dist;
					if (i == g->ball_index && b->has_owner)
						hbr_game_note_touch(g, b->owner_id);
					else if (j == g->ball_index && a->has_owner)
						hbr_game_note_touch(g, a->owner_id);
					dist = hbr_sqrt(d2);
					double nx = dx / dist;
					double ny = dy / dist;
					double f = a->inv_mass / (a->inv_mass + b->inv_mass);
					double pen = r - dist;
					double pa = pen * f;
					double pb = pen - pa;
					double rvx, rvy, dot;
					a->pos.x += nx * pa;
					a->pos.y += ny * pa;
					b->pos.x -= nx * pb;
					b->pos.y -= ny * pb;
					rvx = a->speed.x - b->speed.x;
					rvy = a->speed.y - b->speed.y;
					dot = nx * rvx + ny * rvy;
					if (dot < 0) {
						double bq = a->b_coef * b->b_coef;
						double imp, ia;
						dot *= bq + 1;
						imp = dot * f;
						a->speed.x -= nx * imp;
						a->speed.y -= ny * imp;
						ia = dot - imp;
						b->speed.x += nx * ia;
						b->speed.y += ny * ia;
					}
				}
			}
		}

		if (a->inv_mass == 0)
			continue;

		// vs planes
		for (j = 0; j < st->n_planes; ++j) {
			const struct hbr_plane *p = &st->planes[j];
			if ((p->c_mask & a->c_group) != 0 && (p->c_group & a->c_mask) != 0) {
				double proj = p->normal.x * a->pos.x + p->normal.y * a->pos.y;
				double dist = p->dist - proj + a->radius;
				if (dist > 0) {
					double vdot;
					a->pos.x += p->normal.x * dist;
					a->pos.y += p->normal.y * dist;
					vdot = a->speed.x * p->normal.x + a->speed.y * p->normal.y;
					if (vdot < 0) {
						vdot *= a->b_coef * p->b_coef + 1;
						a->speed.x -= p->normal.x * vdot;
						a->speed.y -= p->normal.y * vdot;
					}
				}
			}
		}

		// vs segments
		for (j = 0; j < st->n_segments; ++j) {
			const struct hbr_segment *s = &st->segments[j];
			if (!((s->c_mask & a->c_group) != 0 && (s->c_group & a->c_mask) != 0))
				continue;

			if (s->curve_dist != s->curve_dist) { // Straight segment.
				const struct hbr_vertex *p0 = &st->vertexes[s->v0];
				const struct hbr_vertex *p1 = &st->vertexes[s->v1];
				double nx = p1->x - p0->x;
				double ny = p1->y - p0->y;
				double dx = a->pos.x - p0->x;
				double dy = a->pos.y - p0->y;
				int in_range;
				if (dx * nx + dy * ny > 0) {
					double ex = a->pos.x - p1->x;
					double ey = a->pos.y - p1->y;
					in_range = (ex * nx + ey * ny) < 0;
					dx = ex; dy = ey;
				} else {
					in_range = 0;
				}
				if (in_range) {
					double len = hbr_sqrt(nx * nx + ny * ny);
					double pnx, pny, dist, tmp;
					nx /= len;
					ny /= len;
					tmp = nx; nx = -ny; ny = tmp;   // rotate 90 degrees
					pnx = nx; pny = ny;
					dist = pnx * dx + pny * dy;
					if (dist < 0) {
						dist = -dist;
						pnx = -pnx; pny = -pny;
					}
					if (dist < a->radius) {
						double pen = a->radius - dist;
						double vdot;
						a->pos.x += pnx * pen;
						a->pos.y += pny * pen;
						vdot = pnx * a->speed.x + pny * a->speed.y;
						if (vdot < 0) {
							vdot *= a->b_coef * s->b_coef + 1;
							a->speed.x -= pnx * vdot;
							a->speed.y -= pny * vdot;
						}
					}
				}
			} else { // Curved segment.
				const struct hbr_vertex *p0 = &st->vertexes[s->v0];
				const struct hbr_vertex *p1 = &st->vertexes[s->v1];
				hbr_vec center;
				double cdx, cdy;
				double t3x, t3y;
				int side0, side1, in_arc;
				segment_center(st, s, &center);
				cdx = a->pos.x - center.x;
				cdy = a->pos.y - center.y;
				t3x = p0->x - center.x;
				t3y = p0->y - center.y;
				side0 = (-t3y * cdx + t3x * cdy) > 0;
				t3x = p1->x - center.x;
				t3y = p1->y - center.y;
				side1 = (-t3y * cdx + t3x * cdy) > 0;
				if (s->curve_dist > 0)
					in_arc = side0 ? !side1 : 0;
				else
					in_arc = !side0 ? !side1 : 1;
				if (in_arc) {
					double arc_r = hbr_sqrt(t3x * t3x + t3y * t3y);
					double cd = hbr_sqrt(cdx * cdx + cdy * cdy);
					double d = cd - arc_r;
					if (d < 0) {
						d = -d;
						cdx = -cdx; cdy = -cdy;
					}
					if (d < a->radius) {
						double len = hbr_sqrt(cdx * cdx + cdy * cdy);
						double pen, vdot;
						cdx /= len;
						cdy /= len;
						pen = a->radius - d;
						a->pos.x += cdx * pen;
						a->pos.y += cdy * pen;
						vdot = cdx * a->speed.x + cdy * a->speed.y;
						if (vdot < 0) {
							vdot *= a->b_coef * s->b_coef + 1;
							a->speed.x -= cdx * vdot;
							a->speed.y -= cdy * vdot;
						}
					}
				}
			}
		}

		// vs vertexes
		for (j = 0; j < st->n_vertexes; ++j) {
			const struct hbr_vertex *v = &st->vertexes[j];
			if ((v->c_mask & a->c_group) != 0 && (v->c_group & a->c_mask) != 0) {
				double dx = a->pos.x - v->x;
				double dy = a->pos.y - v->y;
				double d2 = dx * dx + dy * dy;
				if (d2 > 0 && d2 <= a->radius * a->radius) {
					double dist = hbr_sqrt(d2);
					double nx = dx / dist;
					double ny = dy / dist;
					double pen = a->radius - dist;
					double vdot;
					a->pos.x += nx * pen;
					a->pos.y += ny * pen;
					vdot = nx * a->speed.x + ny * a->speed.y;
					if (vdot < 0) {
						vdot *= a->b_coef * v->b_coef + 1;
						a->speed.x -= nx * vdot;
						a->speed.y -= ny * vdot;
					}
				}
			}
		}
	}
}
