#include "internal.h"
#include <string.h>
#include <stdio.h>

static int team_direction(enum hbr_team t) { return t == HBR_RED ? -1 : (t == HBR_BLUE ? 1 : 0); }
static uint32_t team_cgroup(enum hbr_team t) { return t == HBR_RED ? 2 : (t == HBR_BLUE ? 4 : 0); }
static int32_t team_color(enum hbr_team t) { return t == HBR_RED ? 15035990 : (t == HBR_BLUE ? 5671397 : 16777215); }

static struct hbr_player *get_player(struct hbr_game *g, uint32_t owner_id)
{
	for (int i = 0; i < g->n_players; ++i)
		if (g->players[i].owner_id == owner_id)
			return &g->players[i];
	return NULL;
}

static int get_player_index(struct hbr_game *g, uint32_t owner_id)
{
	for (int i = 0; i < g->n_players; ++i)
		if (g->players[i].owner_id == owner_id)
			return i;
	return -1;
}

// Guarda el último toque/disparo del balón. El id es estable aunque el
// jugador cambie de equipo, se reordene la lista o salga de la sala.
void hbr_game_note_touch(struct hbr_game *g, uint32_t owner_id)
{
	struct hbr_player *p = get_player(g, owner_id);
	if (p == NULL) return;
	g->last_touch_owner_id = p->owner_id;
	g->last_touch_team = p->team;
	snprintf(g->last_touch_name, sizeof(g->last_touch_name), "%s", p->name);
}

static void record_goal_author(struct hbr_game *g, enum hbr_team beneficiary)
{
	struct hbr_player *p = g->last_touch_owner_id
		? get_player(g, g->last_touch_owner_id) : NULL;
	g->last_goal_scorer_id = g->last_touch_owner_id;
	g->last_goal_scorer_name[0] = '\0';
	g->last_goal_scorer_team = p != NULL ? p->team : g->last_touch_team;
	g->last_goal_own = false;
	if (g->last_touch_owner_id != 0 || g->last_touch_name[0] != '\0') {
		snprintf(g->last_goal_scorer_name, sizeof(g->last_goal_scorer_name),
				"%s", p != NULL ? p->name : g->last_touch_name);
		if (p != NULL) g->last_goal_scorer_team = p->team;
		g->last_goal_own = g->last_touch_team != HBR_SPEC
			&& g->last_goal_scorer_team != HBR_SPEC
			&& g->last_goal_scorer_team != beneficiary;
	}
}

static void remove_disc_at(struct hbr_game *g, int k)
{
	if (k < 0 || k >= g->n_discs) return;
	for (int i = k; i < g->n_discs - 1; ++i)
		g->discs[i] = g->discs[i + 1];
	g->n_discs--;
	if (g->ball_index > k) g->ball_index--;
	for (int i = 0; i < g->n_players; ++i) {
		if (g->players[i].disc_index == k) g->players[i].disc_index = -1;
		else if (g->players[i].disc_index > k) g->players[i].disc_index--;
	}
}

static void disc_from_spawn(struct hbr_disc *d, const struct hbr_disc_spawn *s)
{
	d->pos = s->pos;
	d->speed = s->speed;
	d->radius = s->radius;
	d->b_coef = s->b_coef;
	d->inv_mass = s->inv_mass;
	d->damping = s->damping;
	d->color = (int32_t)s->color;
	d->c_mask = s->c_mask;
	d->c_group = s->c_group;
	d->owner_id = 0;
	d->has_owner = false;
}

static void init_player_disc(struct hbr_game *g, struct hbr_player *p)
{
	struct hbr_disc *d;
	const struct hbr_player_physics *pp = &g->stadium.player_physics;
	if (p->team == HBR_SPEC) {
		p->disc_index = -1;
		return;
	}
	p->input = 0;
	if (p->disc_index < 0) {
		p->disc_index = g->n_discs;
		memset(&g->discs[g->n_discs], 0, sizeof(g->discs[0]));
		g->n_discs++;
	}
	d = &g->discs[p->disc_index];
	d->color = team_color(p->team);
	d->radius = 15;
	d->inv_mass = pp->inv_mass;
	d->damping = pp->damping;
	d->b_coef = pp->b_coef;
	d->c_mask = 5 | 2 | 32;
	d->c_group = team_cgroup(p->team);
	d->pos.x = team_direction(p->team) * g->stadium.camera_width;
	d->pos.y = 0;
	d->speed.x = 0;
	d->speed.y = 0;
	d->owner_id = p->owner_id;
	d->has_owner = true;
}

static hbr_vec spawn_position(const struct hbr_stadium *st, enum hbr_team team, int index)
{
	hbr_vec v;
	int row = (index + 1) >> 1;
	if ((index & 1) == 0) row = -row;
	v.x = st->spawn_distance * team_direction(team);
	v.y = row * 55;
	return v;
}

static void kick_off(struct hbr_game *g)
{
	struct hbr_disc *ball;
	int red_n = 0, blue_n = 0;
	g->rules_state = 0;
	g->last_touch_owner_id = 0;
	g->last_touch_name[0] = '\0';
	g->last_touch_team = HBR_SPEC;
	ball = &g->discs[g->ball_index];
	disc_from_spawn(ball, &g->stadium.ball_physics);
	ball->pos.x = 0; ball->pos.y = 0;
	ball->speed.x = 0; ball->speed.y = 0;
	for (int i = 0; i < g->n_players; ++i) {
		struct hbr_player *p = &g->players[i];
		init_player_disc(g, p);
		if (p->team == HBR_RED) {
			hbr_vec s = spawn_position(&g->stadium, HBR_RED, red_n);
			g->discs[p->disc_index].pos = s;
			red_n++;
			p->number = red_n;
		} else if (p->team == HBR_BLUE) {
			hbr_vec s = spawn_position(&g->stadium, HBR_BLUE, blue_n);
			g->discs[p->disc_index].pos = s;
			blue_n++;
			p->number = blue_n;
		}
	}
}

static void start_match(struct hbr_game *g)
{
	struct hbr_disc *ball;
	if (g->sim_active) return;
	g->sim_active = true;
	g->n_discs = 0;
	// The ball is disc 0 (its physics is set at kickoff).
	ball = &g->discs[0];
	memset(ball, 0, sizeof(*ball));
	ball->radius = 10;
	ball->inv_mass = 1;
	ball->b_coef = 0.5;
	ball->damping = 0.99;
	ball->color = 16777215;
	ball->c_mask = (uint32_t)-1;
	ball->c_group = 1;
	g->ball_index = 0;
	g->n_discs = 1;
	for (int i = 0; i < g->stadium.n_discs; ++i)
		disc_from_spawn(&g->discs[g->n_discs++], &g->stadium.discs[i]);
	g->kick_off_team = HBR_RED;
	g->red_score = 0;
	g->blue_score = 0;
	g->last_goal_scorer_id = 0;
	g->last_goal_scorer_name[0] = '\0';
	g->last_goal_scorer_team = HBR_SPEC;
	g->last_goal_own = false;
	g->match_timer = 0;
	g->pause_timer = 0;
	kick_off(g);
}

static void stop_match(struct hbr_game *g)
{
	g->sim_active = false;
	g->n_discs = 0;
	for (int i = 0; i < g->n_players; ++i) {
		g->players[i].disc_index = -1;
		g->players[i].number = 0;
	}
}

static void start_end_game_state(struct hbr_game *g)
{
	g->rules_state_timer = 300;
	g->rules_state = 3;
}

static enum hbr_team check_goal(const struct hbr_stadium *st, hbr_vec cur, hbr_vec old)
{
	for (int i = 0; i < st->n_goals; ++i) {
		const struct hbr_goal *gl = &st->goals[i];
		hbr_vec p0 = gl->p0, p1 = gl->p1;
		double tx = old.x - cur.x;
		double ty = old.y - cur.y;
		double ax = p0.x - cur.x;
		double ay = p0.y - cur.y;
		int s1 = (-ay * tx + ax * ty) > 0;
		double bx = p1.x - cur.x;
		double by = p1.y - cur.y;
		int crossed;
		if (s1 == ((-by * tx + bx * ty) > 0)) {
			crossed = 0;
		} else {
			double ex = p1.x - p0.x;
			double ey = p1.y - p0.y;
			double fx = cur.x - p0.x;
			double fy = cur.y - p0.y;
			int s2 = (-fy * ex + fx * ey) > 0;
			double gx = old.x - p0.x;
			double gy = old.y - p0.y;
			crossed = (s2 != ((-gy * ex + gx * ey) > 0));
		}
		if (crossed)
			return gl->team;
	}
	return HBR_SPEC;
}

void hbr_game_update(struct hbr_game *g)
{
	struct hbr_disc *ball;
	const struct hbr_player_physics *pp = &g->stadium.player_physics;

	if (!g->sim_active) return;
	if (g->pause_timer > 0) {
		if (g->pause_timer < 120) g->pause_timer--;
		return;
	}

	ball = &g->discs[g->ball_index];

	for (int i = 0; i < g->n_players; ++i) {
		struct hbr_player *p = &g->players[i];
		struct hbr_disc *d;
		double bx, by, d2, dist, gap, mx, my, acc;
		if (p->disc_index < 0) continue;
		d = &g->discs[p->disc_index];

		bx = ball->pos.x - d->pos.x;
		by = ball->pos.y - d->pos.y;
		d2 = bx * bx + by * by;
		dist = hbr_sqrt(d2);
		gap = dist - ball->radius - d->radius;

		if ((p->input & 16) == 0) p->auto_kick = false;

		if (p->auto_kick) {
			if (gap < 4) {
				if (pp->kick_strength != 0) {
					double l = hbr_sqrt(bx * bx + by * by);
					double ks = pp->kick_strength;
					double im = ball->inv_mass;
					bx /= l; by /= l;
					bx *= ks; by *= ks;
					ball->speed.x += bx * im;
					ball->speed.y += by * im;
				}
				hbr_game_note_touch(g, p->owner_id);
				p->auto_kick = false;
			}
		}

		mx = 0; my = 0;
		if (p->input & 1) my -= 1;
		if (p->input & 2) my += 1;
		if (p->input & 4) mx -= 1;
		if (p->input & 8) mx += 1;
		if (mx != 0 && my != 0) {
			double l = hbr_sqrt(mx * mx + my * my);
			mx /= l; my /= l;
		}
		acc = p->auto_kick ? pp->kicking_acceleration : pp->acceleration;
		d->speed.x += mx * acc;
		d->speed.y += my * acc;
		d->damping = p->auto_kick ? pp->kicking_damping : pp->damping;
	}

	hbr_sim_update(g);

	if (g->rules_state == 0) {
		uint32_t mask = (g->kick_off_team == HBR_RED) ? (5u | 2u | 32u | 8u)
		                                              : (5u | 2u | 32u | 16u);
		for (int i = 0; i < g->n_players; ++i)
			if (g->players[i].disc_index >= 0)
				g->discs[g->players[i].disc_index].c_mask = mask;
		if (ball->speed.x * ball->speed.x + ball->speed.y * ball->speed.y > 0) {
			g->rules_state = 1;
			g->old_ball_pos = ball->pos;
		}
	} else if (g->rules_state == 1) {
		enum hbr_team scored;
		g->match_timer += 0.016666666666666666;
		for (int i = 0; i < g->n_players; ++i)
			if (g->players[i].disc_index >= 0)
				g->discs[g->players[i].disc_index].c_mask = 5u | 2u | 32u;
		scored = check_goal(&g->stadium, ball->pos, g->old_ball_pos);
		if (scored == HBR_RED) {
			g->rules_state = 2;
			g->kick_off_team = HBR_RED;
			record_goal_author(g, HBR_BLUE);
			g->blue_score++;
		} else if (scored == HBR_BLUE) {
			g->rules_state = 2;
			g->kick_off_team = HBR_BLUE;
			record_goal_author(g, HBR_RED);
			g->red_score++;
		}
		if (g->rules_state == 2) {
			g->rules_state_timer = 150;
		} else if (g->time_limit > 0 && g->match_timer >= g->time_limit * 60) {
			if (g->red_score != g->blue_score)
				start_end_game_state(g);
		}
		g->old_ball_pos = ball->pos;
	} else if (g->rules_state == 2) {
		g->rules_state_timer--;
		if (g->rules_state_timer <= 0) {
			if ((g->score_limit > 0 &&
					(g->red_score >= g->score_limit || g->blue_score >= g->score_limit)) ||
					(g->time_limit > 0 && g->match_timer >= g->time_limit * 60 &&
					g->red_score != g->blue_score))
				start_end_game_state(g);
			else
				kick_off(g);
		}
	} else if (g->rules_state == 3) {
		g->rules_state_timer--;
		if (g->rules_state_timer <= 0) {
			stop_match(g);
			return;
		}
	}
}

static void move_player_to_end(struct hbr_game *g, int k)
{
	struct hbr_player tmp = g->players[k];
	for (int i = k; i < g->n_players - 1; ++i)
		g->players[i] = g->players[i + 1];
	g->players[g->n_players - 1] = tmp;
}

void hbr_apply_event(struct hbr_game *g, const struct hbr_event *ev)
{
	uint32_t sender = ev->sender_id;
	struct hbr_player *s;

	switch (ev->type) {
	case HBR_A_NEW_PLAYER:
		if (sender != 0) return;
		if (g->n_players >= HBR_MAX_PLAYERS) return;
		{
			struct hbr_player *p = &g->players[g->n_players++];
			memset(p, 0, sizeof(*p));
			p->owner_id = ev->new_player.owner_id;
			p->admin = ev->new_player.admin;
			p->team = HBR_SPEC;
			p->disc_index = -1;
			snprintf(p->name, sizeof(p->name), "%s", ev->new_player.name);
		}
		return;

	case HBR_A_REMOVE_PLAYER: {
		int idx;
		if (!ev->remove_player.has_reason && sender != 0) return;
		if (ev->remove_player.owner_id == 0) return;
		if (sender != 0) {
			s = get_player(g, sender);
			if (s == NULL || !s->admin) return;
		}
		idx = get_player_index(g, ev->remove_player.owner_id);
		if (idx < 0) return;
		if (g->sim_active && g->players[idx].disc_index >= 0)
			remove_disc_at(g, g->players[idx].disc_index);
		for (int i = idx; i < g->n_players - 1; ++i)
			g->players[i] = g->players[i + 1];
		g->n_players--;
		return;
	}

	case HBR_A_START_MATCH:
		if (g->sim_active) return;
		s = get_player(g, sender);
		if (s == NULL || !s->admin) return;
		start_match(g);
		return;

	case HBR_A_STOP_MATCH:
		s = get_player(g, sender);
		if (s == NULL || !s->admin) return;
		stop_match(g);
		return;

	case HBR_A_DISC_MOVE:
		s = get_player(g, sender);
		if (s != NULL) {
			if ((s->input & 16) == 0 && (ev->disc_move.input & 16) != 0)
				s->auto_kick = true;
			s->input = ev->disc_move.input & 255;
		}
		return;

	case HBR_A_CHANGE_TEAM: {
		int ti;
		struct hbr_player *t;
		bool allowed;
		s = get_player(g, sender);
		ti = get_player_index(g, ev->change_team.player_id);
		if (s == NULL || ti < 0) return;
		t = &g->players[ti];
		allowed = s->admin;
		if (!allowed) {
			if (t == s && !g->teams_locked) allowed = !g->sim_active;
			else allowed = false;
		}
		if (!allowed) return;
		if (t->team != ev->change_team.team) {
			t->team = ev->change_team.team;
			move_player_to_end(g, ti);
			if (g->sim_active) {
				struct hbr_player *tp = &g->players[g->n_players - 1];
				if (tp->disc_index >= 0) {
					remove_disc_at(g, tp->disc_index);
					tp->disc_index = -1;
				}
				init_player_disc(g, tp);
			}
		}
		return;
	}

	case HBR_A_TEAMS_LOCK:
		s = get_player(g, sender);
		if (s == NULL || !s->admin) return;
		g->teams_locked = ev->teams_lock.lock;
		return;

	case HBR_A_GAME_SETTING:
		s = get_player(g, sender);
		if (s == NULL || !s->admin) return;
		if (ev->game_setting.setting_id == 0) {
			int v = ev->game_setting.value;
			g->score_limit = v < 0 ? 0 : (v > 10 ? 10 : v);
		} else if (ev->game_setting.setting_id == 1) {
			int v = ev->game_setting.value;
			g->time_limit = v < 0 ? 0 : (v > 90 ? 90 : v);
		}
		return;

	case HBR_A_ADMIN:
		if (sender != 0) {
			s = get_player(g, sender);
			if (s == NULL || !s->admin) return;
		}
		{
			struct hbr_player *t = get_player(g, ev->admin.player_id);
			if (t == NULL || t->owner_id == 0) return;
			t->admin = ev->admin.admin;
		}
		return;

	case HBR_A_STADIUM:
		s = get_player(g, sender);
		if (s == NULL || !s->admin) return;
		if (g->sim_active) return;
		if (ev->stadium.stadium != NULL)
			g->stadium = *ev->stadium.stadium;
		return;

	case HBR_A_PAUSE:
		if (!g->sim_active) return;
		s = get_player(g, sender);
		if (s == NULL || !s->admin) return;
		if (!ev->pause.paused) {
			if (g->pause_timer == 120) g->pause_timer = 119;
		} else {
			g->pause_timer = 120;
		}
		return;

	case HBR_A_LOGIC_UPDATE:
		if (sender != 0) return;
		if (g->sim_active) {
			for (int it = 0; it < 2; ++it) {
				for (int i = 0; i < g->n_players; ++i) {
					struct hbr_player *p = &g->players[i];
					struct hbr_disc *d;
					if (p->disc_index < 0) continue;
					d = &g->discs[p->disc_index];
					if (p->input & 1) d->speed.y -= 0.1;
					if (p->input & 2) d->speed.y += 0.1;
					if (p->input & 4) d->speed.x -= 0.1;
					if (p->input & 8) d->speed.x += 0.1;
				}
				hbr_sim_update(g);
			}
		}
		return;

	case HBR_A_AVATAR: {
		struct hbr_player *p = get_player(g, ev->sender_id);
		if (p != NULL && ev->avatar.avatar != NULL)
			snprintf(p->avatar, sizeof(p->avatar), "%s", ev->avatar.avatar);
		return;
	}

	case HBR_A_CHAT:
	case HBR_A_DESYNC:
	case HBR_A_PING:
	case HBR_A_HANDICAP:
	case HBR_A_TEAM_COLORS:
	default:
		return;
	}
}
