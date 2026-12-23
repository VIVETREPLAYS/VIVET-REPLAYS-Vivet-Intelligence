#include "internal.h"
#include "stream_reader.h"
#include "default_stadiums.h"
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

#define HBR_MAGIC 0x48425250u   // "HBRP"

static void read_str(struct hb_stream_reader *s, char *buf, size_t cap)
{
	uint16_t len = hb_stream_reader_uint16(s);
	hb_stream_reader_string_ascii(s, len, cap, buf);
}

static void skip_str(struct hb_stream_reader *s)
{
	char tmp[1];
	uint16_t len = hb_stream_reader_uint16(s);
	hb_stream_reader_string_ascii(s, len, sizeof(tmp), tmp);
}

static char *read_str_dup(struct hb_stream_reader *s)
{
	uint16_t len = hb_stream_reader_uint16(s);
	char *out = malloc((size_t)len + 1);
	if (out == NULL) {
		skip_str(s);
		return NULL;
	}
	hb_stream_reader_string_ascii(s, len, (size_t)len + 1, out);
	return out;
}

static enum hbr_team team_from_byte(uint8_t b)
{
	return b == 1 ? HBR_RED : (b == 2 ? HBR_BLUE : HBR_SPEC);
}

static void parse_disc_spawn(struct hb_stream_reader *s, struct hbr_disc_spawn *d)
{
	d->pos.x = hb_stream_reader_double(s);
	d->pos.y = hb_stream_reader_double(s);
	d->speed.x = hb_stream_reader_double(s);
	d->speed.y = hb_stream_reader_double(s);
	d->radius = hb_stream_reader_double(s);
	d->b_coef = hb_stream_reader_double(s);
	d->inv_mass = hb_stream_reader_double(s);
	d->damping = hb_stream_reader_double(s);
	d->color = hb_stream_reader_uint32(s);
	d->c_mask = hb_stream_reader_uint32(s);
	d->c_group = hb_stream_reader_uint32(s);
}

// Parses one stadium. Built-in stadiums (id 0..9) only store their id in the
// .hbr stream; their geometry/física comes from the generated table.
static int parse_stadium(struct hb_stream_reader *s, struct hbr_stadium *st)
{
	uint8_t id, n;
	int i;
	memset(st, 0, sizeof(*st));
	id = hb_stream_reader_uint8(s);
	if (id < 10) {
		if (hbr_load_default_stadium(id, st) != 0)
			return -1;
		return 0;
	}
	st->default_id = -1;

	read_str(s, st->name, sizeof(st->name));
	st->bg_type = hb_stream_reader_uint8(s);
	st->bg_width = hb_stream_reader_double(s);
	st->bg_height = hb_stream_reader_double(s);
	st->bg_kickoff_radius = hb_stream_reader_double(s);
	st->bg_corner_radius = hb_stream_reader_double(s);
	st->bg_goal_line = hb_stream_reader_double(s);
	st->bg_color = hb_stream_reader_uint32(s);
	st->camera_width = hb_stream_reader_double(s);
	st->camera_height = hb_stream_reader_double(s);
	st->spawn_distance = hb_stream_reader_double(s);

	n = hb_stream_reader_uint8(s);
	st->n_vertexes = n;
	for (i = 0; i < n; ++i) {
		struct hbr_vertex *v = &st->vertexes[i];
		v->x = hb_stream_reader_double(s);
		v->y = hb_stream_reader_double(s);
		v->b_coef = hb_stream_reader_double(s);
		v->c_mask = hb_stream_reader_uint32(s);
		v->c_group = hb_stream_reader_uint32(s);
	}

	n = hb_stream_reader_uint8(s);
	st->n_segments = n;
	for (i = 0; i < n; ++i) {
		struct hbr_segment *g = &st->segments[i];
		g->v0 = hb_stream_reader_uint8(s);
		g->v1 = hb_stream_reader_uint8(s);
		g->b_coef = hb_stream_reader_double(s);
		g->c_mask = hb_stream_reader_uint32(s);
		g->c_group = hb_stream_reader_uint32(s);
		g->curve_dist = hb_stream_reader_double(s);
		g->vis = hb_stream_reader_bool(s);
		g->color = hb_stream_reader_uint32(s);
	}

	n = hb_stream_reader_uint8(s);
	st->n_planes = n;
	for (i = 0; i < n; ++i) {
		struct hbr_plane *p = &st->planes[i];
		p->normal.x = hb_stream_reader_double(s);
		p->normal.y = hb_stream_reader_double(s);
		p->dist = hb_stream_reader_double(s);
		p->b_coef = hb_stream_reader_double(s);
		p->c_mask = hb_stream_reader_uint32(s);
		p->c_group = hb_stream_reader_uint32(s);
	}

	n = hb_stream_reader_uint8(s);
	st->n_goals = n;
	for (i = 0; i < n; ++i) {
		struct hbr_goal *gl = &st->goals[i];
		gl->p0.x = hb_stream_reader_double(s);
		gl->p0.y = hb_stream_reader_double(s);
		gl->p1.x = hb_stream_reader_double(s);
		gl->p1.y = hb_stream_reader_double(s);
		gl->team = hb_stream_reader_bool(s) ? HBR_RED : HBR_BLUE;
	}

	n = hb_stream_reader_uint8(s);
	st->n_discs = n;
	for (i = 0; i < n; ++i)
		parse_disc_spawn(s, &st->discs[i]);

	st->player_physics.b_coef = hb_stream_reader_double(s);
	st->player_physics.inv_mass = hb_stream_reader_double(s);
	st->player_physics.damping = hb_stream_reader_double(s);
	st->player_physics.acceleration = hb_stream_reader_double(s);
	st->player_physics.kicking_acceleration = hb_stream_reader_double(s);
	st->player_physics.kicking_damping = hb_stream_reader_double(s);
	st->player_physics.kick_strength = hb_stream_reader_double(s);

	parse_disc_spawn(s, &st->ball_physics);
	return 0;
}

static struct hbr_event *push_event(struct hbr_replay *r)
{
	if (r->n_events == r->cap_events) {
		size_t nc = r->cap_events ? r->cap_events * 2 : 1024;
		struct hbr_event *ne = realloc(r->events, nc * sizeof(*ne));
		if (ne == NULL) return NULL;
		r->events = ne;
		r->cap_events = nc;
	}
	return &r->events[r->n_events++];
}

static int parse_events(struct hbr_replay *r)
{
	struct hb_stream_reader *s = r->stream;
	uint32_t frame = 0;

	while (s->offset < s->len) {
		struct hbr_event *ev;
		if (hb_stream_reader_bool(s))
			frame += hb_stream_reader_uint32(s);
		ev = push_event(r);
		if (ev == NULL) return -1;
		memset(ev, 0, sizeof(*ev));
		ev->frame = frame;
		ev->sender_id = hb_stream_reader_uint32(s);
		ev->type = hb_stream_reader_uint8(s);

		switch (ev->type) {
		case HBR_A_NEW_PLAYER:
			ev->new_player.owner_id = hb_stream_reader_uint32(s);
			read_str(s, ev->new_player.name, sizeof(ev->new_player.name));
			ev->new_player.admin = hb_stream_reader_bool(s);
			skip_str(s); // country
			break;
		case HBR_A_REMOVE_PLAYER:
			ev->remove_player.owner_id = hb_stream_reader_uint16(s);
			ev->remove_player.has_reason = hb_stream_reader_bool(s);
			if (ev->remove_player.has_reason) skip_str(s);
			ev->remove_player.ban = hb_stream_reader_bool(s);
			break;
		case HBR_A_CHAT:
			read_str(s, ev->chat.text, sizeof(ev->chat.text));
			break;
		case HBR_A_DISC_MOVE:
			ev->disc_move.input = hb_stream_reader_uint8(s);
			break;
		case HBR_A_CHANGE_TEAM:
			ev->change_team.player_id = hb_stream_reader_uint32(s);
			ev->change_team.team = team_from_byte(hb_stream_reader_uint8(s));
			break;
		case HBR_A_TEAMS_LOCK:
			ev->teams_lock.lock = hb_stream_reader_bool(s);
			break;
		case HBR_A_GAME_SETTING:
			ev->game_setting.setting_id = hb_stream_reader_uint8(s);
			ev->game_setting.value = hb_stream_reader_int32(s);
			break;
		case HBR_A_AVATAR:
			ev->avatar.avatar = read_str_dup(s);
			break;
		case HBR_A_ADMIN:
			ev->admin.player_id = hb_stream_reader_uint32(s);
			ev->admin.admin = hb_stream_reader_bool(s);
			break;
		case HBR_A_STADIUM: {
			uint32_t size = hb_stream_reader_uint32(s);
			struct hb_stream_reader *slice = hb_stream_reader_slice(s, size);
			hb_stream_reader_inflate(slice, true);
			ev->stadium.stadium = malloc(sizeof(struct hbr_stadium));
			if (ev->stadium.stadium != NULL)
				parse_stadium(slice, ev->stadium.stadium);
			hb_stream_reader_free(slice);
			break;
		}
		case HBR_A_PAUSE:
			ev->pause.paused = hb_stream_reader_bool(s);
			break;
		case HBR_A_PING: {
			uint8_t cnt = hb_stream_reader_uint8(s);
			ev->ping.count = cnt;
			for (int i = 0; i < cnt; ++i)
				ev->ping.pings[i] = hb_stream_reader_uint8(s);
			break;
		}
		case HBR_A_HANDICAP:
			(void)hb_stream_reader_uint16(s);
			break;
		case HBR_A_TEAM_COLORS: {
			uint8_t nc;
			(void)hb_stream_reader_uint8(s); // team
			nc = hb_stream_reader_uint8(s);
			if (nc > 3) nc = 3;
			for (int i = 0; i < nc; ++i)
				(void)hb_stream_reader_int32(s);
			(void)hb_stream_reader_int16(s); // angle
			(void)hb_stream_reader_int32(s); // text color
			break;
		}
		case HBR_A_LOGIC_UPDATE:
		case HBR_A_START_MATCH:
		case HBR_A_STOP_MATCH:
		case HBR_A_DESYNC:
			break;
		default: // Unknown action
			return 0;
		}
	}
	return 0;
}

static void resolve_player_name(const struct hbr_replay *r, uint32_t id,
		char *out, size_t cap)
{
	for (int i = 0; i < r->game.n_players; ++i)
		if (r->game.players[i].owner_id == id) {
			snprintf(out, cap, "%s", r->game.players[i].name);
			return;
		}
	for (size_t i = 0; i < r->n_events; ++i)
		if (r->events[i].type == HBR_A_NEW_PLAYER &&
				r->events[i].new_player.owner_id == id) {
			snprintf(out, cap, "%s", r->events[i].new_player.name);
			return;
		}
	out[0] = '\0';
}

struct hbr_replay *hbr_open(const char *path, const char **err)
{
	struct hbr_replay *r = calloc(1, sizeof(*r));
	struct hb_stream_reader *s;
	struct hbr_game *g;
	uint32_t magic, n;

	if (r == NULL) { if (err) *err = "out of memory"; return NULL; }
	r->stream = s = hb_stream_reader_from_file(path);
	g = &r->game;

	r->version = hb_stream_reader_uint32(s);
	magic = hb_stream_reader_uint32(s);
	if (magic != HBR_MAGIC) {
		if (err) *err = "not an .hbr file (bad magic)";
		goto fail;
	}
	r->total_frames = hb_stream_reader_uint32(s);
	hb_stream_reader_inflate(s, false);
	r->start_frame = hb_stream_reader_uint32(s);

	read_str(s, g->room_name, sizeof(g->room_name));
	g->teams_locked = hb_stream_reader_bool(s);
	g->score_limit = hb_stream_reader_uint8(s);
	g->time_limit = hb_stream_reader_uint8(s);
	g->rules_state_timer = hb_stream_reader_int32(s);
	g->rules_state = hb_stream_reader_uint8(s);
	g->kick_off_team = team_from_byte(hb_stream_reader_uint8(s));
	g->old_ball_pos.x = hb_stream_reader_double(s);
	g->old_ball_pos.y = hb_stream_reader_double(s);
	g->red_score = hb_stream_reader_int32(s);
	g->blue_score = hb_stream_reader_int32(s);
	g->match_timer = hb_stream_reader_double(s);
	g->pause_timer = hb_stream_reader_uint8(s);

	if (parse_stadium(s, &g->stadium) != 0) {
		if (err) *err = "default (built-in) stadiums are not yet supported";
		goto fail;
	}

	g->sim_active = hb_stream_reader_bool(s);
	g->ball_index = 0;
	if (g->sim_active) {
		n = hb_stream_reader_uint32(s);
		if (n > HBR_MAX_DISCS) { if (err) *err = "too many discs"; goto fail; }
		g->n_discs = (int)n;
		for (uint32_t i = 0; i < n; ++i) {
			struct hbr_disc *d = &g->discs[i];
			d->pos.x = hb_stream_reader_double(s);
			d->pos.y = hb_stream_reader_double(s);
			d->speed.x = hb_stream_reader_double(s);
			d->speed.y = hb_stream_reader_double(s);
			d->radius = hb_stream_reader_double(s);
			d->b_coef = hb_stream_reader_double(s);
			d->inv_mass = hb_stream_reader_double(s);
			d->damping = hb_stream_reader_double(s);
			d->color = hb_stream_reader_int32(s);
			d->c_mask = hb_stream_reader_uint32(s);
			d->c_group = hb_stream_reader_uint32(s);
		}
	}

	n = hb_stream_reader_uint32(s);
	if (n > HBR_MAX_PLAYERS) { if (err) *err = "too many players"; goto fail; }
	g->n_players = (int)n;
	for (uint32_t i = 0; i < n; ++i) {
		struct hbr_player *p = &g->players[i];
		memset(p, 0, sizeof(*p));
		p->owner_id = hb_stream_reader_uint32(s);
		read_str(s, p->name, sizeof(p->name));
		p->admin = hb_stream_reader_bool(s);
		p->team = team_from_byte(hb_stream_reader_uint8(s));
		p->number = hb_stream_reader_uint8(s);
		read_str(s, p->avatar, sizeof(p->avatar));
		p->input = hb_stream_reader_int32(s);
		p->auto_kick = hb_stream_reader_bool(s);
		p->desync = hb_stream_reader_bool(s);
		skip_str(s); // country
		if (r->version >= 11) (void)hb_stream_reader_uint16(s); // handicap
		p->disc_index = hb_stream_reader_int32(s);
	}

	// Team colors (shirts) trailer, present for v12+
	if (r->version >= 12) {
		for (int t = 0; t < 2; ++t) {
			uint8_t nc;
			(void)hb_stream_reader_int16(s); // angle
			(void)hb_stream_reader_int32(s); // text color
			nc = hb_stream_reader_uint8(s);
			for (int c = 0; c < nc; ++c)
				(void)hb_stream_reader_int32(s);
		}
	}

	if (parse_events(r) != 0) {
		if (err) *err = "failed to parse event stream";
		goto fail;
	}

	r->current_frame = 0;
	r->next_event = 0;
	r->initial_game = g[0];   // snapshot for rewinds (events never mutate the header state)

	// Collect chat messages (while r->game is still the header).
	{
		size_t i, k = 0;
		for (i = 0; i < r->n_events; ++i)
			if (r->events[i].type == HBR_A_CHAT) r->n_chat++;
		if (r->n_chat > 0) {
			r->chat = calloc(r->n_chat, sizeof(*r->chat));
			if (r->chat == NULL) { if (err) *err = "out of memory"; goto fail; }
			for (i = 0; i < r->n_events; ++i) {
				if (r->events[i].type != HBR_A_CHAT) continue;
				r->chat[k].frame = r->events[i].frame;
				snprintf(r->chat[k].text, sizeof(r->chat[k].text), "%s",
						r->events[i].chat.text);
				resolve_player_name(r, r->events[i].sender_id,
						r->chat[k].name, sizeof(r->chat[k].name));
				k++;
			}
		}
	}

	// Simulate the replay once to record goal timestamps and match starts, then
	// rewind to the start.
	{
		bool prev_active = g->sim_active;
		int prev_red = g->red_score, prev_blue = g->blue_score;
		while (hbr_step(r)) {
			uint32_t f = r->current_frame;
			if (g->sim_active && !prev_active &&
					r->n_match_starts < HBR_MAX_MATCH_STARTS)
				r->match_starts[r->n_match_starts++] = f;
			if ((g->red_score > prev_red || g->blue_score > prev_blue) &&
					r->n_goals < HBR_MAX_GOAL_TS) {
				r->goals[r->n_goals].frame = f;
				r->goals[r->n_goals].game_ticks =
					(uint32_t)(g->match_timer * 60.0 + 0.5);
				r->goals[r->n_goals].team =
					g->red_score > prev_red ? HBR_RED : HBR_BLUE;
				r->goals[r->n_goals].scorer_id = g->last_goal_scorer_id;
				r->goals[r->n_goals].scorer_team = g->last_goal_scorer_team;
				r->goals[r->n_goals].own_goal = g->last_goal_own;
				snprintf(r->goals[r->n_goals].scorer_name,
						sizeof(r->goals[r->n_goals].scorer_name),
						"%s", g->last_goal_scorer_name);
				r->n_goals++;
			}
			prev_active = g->sim_active;
			prev_red = g->red_score;
			prev_blue = g->blue_score;
		}
		r->game = r->initial_game;
		r->current_frame = 0;
		r->next_event = 0;
	}
	return r;

fail:
	hbr_close(r);
	return NULL;
}

uint32_t hbr_version(const struct hbr_replay *r) { return r->version; }
uint32_t hbr_total_frames(const struct hbr_replay *r) { return r->total_frames; }
uint32_t hbr_current_frame(const struct hbr_replay *r) { return r->current_frame; }
const struct hbr_game *hbr_game_state(const struct hbr_replay *r) { return &r->game; }

int hbr_step(struct hbr_replay *r)
{
	if (r->current_frame >= r->total_frames)
		return 0;
	while (r->next_event < r->n_events &&
			r->events[r->next_event].frame == r->current_frame) {
		hbr_apply_event(&r->game, &r->events[r->next_event]);
		r->next_event++;
	}
	hbr_game_update(&r->game);
	r->current_frame++;
	return 1;
}

const struct hbr_goal_timestamp *
hbr_goal_timestamps(const struct hbr_replay *r, size_t *count)
{
	if (count) *count = r->n_goals;
	return r->goals;
}

const uint32_t *hbr_match_starts(const struct hbr_replay *r, size_t *count)
{
	if (count) *count = r->n_match_starts;
	return r->match_starts;
}

const struct hbr_chat *hbr_chat_messages(const struct hbr_replay *r, size_t *count)
{
	if (count) *count = r->n_chat;
	return r->chat;
}

void hbr_seek(struct hbr_replay *r, uint32_t frame)
{
	if (frame > r->total_frames) frame = r->total_frames;
	if (frame < r->current_frame) {
		r->game = r->initial_game;
		r->current_frame = 0;
		r->next_event = 0;
	}
	while (r->current_frame < frame)
		if (!hbr_step(r)) break;
}

static void build_audit_events(struct hbr_replay *r);
const struct hbr_audit_event *hbr_audit_events(const struct hbr_replay *r,
		size_t *count)
{
	struct hbr_replay *mutable = (struct hbr_replay *)r;
	if (!mutable) {
		if (count) *count = 0;
		return NULL;
	}
	if (mutable->audit == NULL) build_audit_events(mutable);
	if (count) *count = mutable->n_audit;
	return mutable->audit;
}

static void build_audit_events(struct hbr_replay *r)
{
	struct { uint32_t id; char name[64]; } names[512];
	size_t name_count = 0;
	size_t i, j;

	for (i = 0; i < r->initial_game.n_players && name_count < 512; ++i) {
		names[name_count].id = r->initial_game.players[i].owner_id;
		snprintf(names[name_count].name, sizeof(names[name_count].name), "%s",
				r->initial_game.players[i].name);
		name_count++;
	}
	for (i = 0; i < r->n_events && name_count < 512; ++i) {
		const struct hbr_event *ev = &r->events[i];
		if (ev->type != HBR_A_NEW_PLAYER) continue;
		names[name_count].id = ev->new_player.owner_id;
		snprintf(names[name_count].name, sizeof(names[name_count].name), "%s",
				ev->new_player.name);
		name_count++;
	}

	r->audit = calloc(r->n_events ? r->n_events : 1, sizeof(*r->audit));
	if (r->audit == NULL) return;

	for (i = 0; i < r->n_events; ++i) {
		const struct hbr_event *ev = &r->events[i];
		struct hbr_audit_event *out = &r->audit[r->n_audit];
		const char *actor_name = "";
		struct { uint32_t id; int set; int admin; enum hbr_team team; } lookup;
		lookup.id = ev->sender_id;
		lookup.set = 0;
		for (j = 0; j < name_count; ++j) {
			if (names[j].id == lookup.id) {
				actor_name = names[j].name;
				break;
			}
		}
		if (ev->type == HBR_A_NEW_PLAYER) {
			out->kind = HBR_AUDIT_JOIN;
			out->player_id = ev->new_player.owner_id;
			snprintf(out->name, sizeof(out->name), "%s", ev->new_player.name);
		} else if (ev->type == HBR_A_REMOVE_PLAYER) {
			out->kind = ev->remove_player.ban ? HBR_AUDIT_BAN
					: (ev->remove_player.has_reason ? HBR_AUDIT_KICK : HBR_AUDIT_QUIT);
			out->player_id = ev->remove_player.owner_id;
		} else if (ev->type == HBR_A_ADMIN) {
			out->kind = HBR_AUDIT_ADMIN;
			out->player_id = ev->admin.player_id;
			out->value = ev->admin.admin ? 1 : 0;
		} else if (ev->type == HBR_A_CHANGE_TEAM) {
			out->kind = HBR_AUDIT_TEAM;
			out->player_id = ev->change_team.player_id;
			out->team = ev->change_team.team == HBR_RED ? 1
					: (ev->change_team.team == HBR_BLUE ? 2 : 0);
		} else if (ev->type == HBR_A_PAUSE) {
			out->kind = HBR_AUDIT_PAUSE;
			out->value = ev->pause.paused ? 1 : 0;
		} else {
			continue;
		}
		for (j = 0; j < name_count; ++j) {
			if (names[j].id == out->player_id) {
				snprintf(out->name, sizeof(out->name), "%s", names[j].name);
				break;
			}
		}
		snprintf(out->actor_name, sizeof(out->actor_name), "%s", actor_name);
		out->frame = ev->frame;
		r->n_audit++;
	}
}

void hbr_close(struct hbr_replay *r)
{
	if (r == NULL) return;
	if (r->stream) hb_stream_reader_free(r->stream);
	for (size_t i = 0; i < r->n_events; ++i) {
		if (r->events[i].type == HBR_A_STADIUM)
			free(r->events[i].stadium.stadium);
		else if (r->events[i].type == HBR_A_AVATAR)
			free(r->events[i].avatar.avatar);
	}
	free(r->events);
	free(r->chat);
	free(r->audit);
	free(r);
}
