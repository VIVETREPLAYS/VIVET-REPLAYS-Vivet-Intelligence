/*
 * hbr_export: convierte un replay .hbr antiguo en el JSON que consume VIVET.
 *
 * Además de la simulación (que ya resuelve el lector), este programa expone
 * fotogramas, nombres, chat, goles y la geometría real de los estadios. El
 * formato JSON resultante se integra en el contrato que usa el visor para
 * .hbr2, sin inventar estadísticas que el formato Flash no guarda.
 */
#include "hbr.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_EXPORT_FRAMES 150000u
#define MAX_EXPORT_STADIUMS 128

struct stadium_list {
	struct hbr_stadium *items;
	size_t count;
	size_t capacity;
};

struct name_entry {
	uint32_t id;
	char name[64];
	enum hbr_team team;
};

struct name_list {
	struct name_entry *items;
	size_t count;
	size_t capacity;
};

static void json_string(FILE *out, const char *value)
{
	const unsigned char *p = (const unsigned char *)(value ? value : "");
	fputc('"', out);
	for (; *p; ++p) {
		switch (*p) {
		case '"': fputs("\\\"", out); break;
		case '\\': fputs("\\\\", out); break;
		case '\b': fputs("\\b", out); break;
		case '\f': fputs("\\f", out); break;
		case '\n': fputs("\\n", out); break;
		case '\r': fputs("\\r", out); break;
		case '\t': fputs("\\t", out); break;
		default:
			if (*p < 0x20)
				fprintf(out, "\\u%04x", (unsigned)*p);
			else
				fputc(*p, out);
		}
	}
	fputc('"', out);
}

static void json_number(FILE *out, double value)
{
	if (!isfinite(value)) {
		fputs("null", out);
		return;
	}
	fprintf(out, "%.9g", value);
}

/* El visor de .hbr2 redondea posiciones a una décima; mantenemos la misma
 * precisión para que el tamaño y el movimiento sean equivalentes. */
static void json_frame_number(FILE *out, double value)
{
	if (!isfinite(value)) {
		fputs("null", out);
		return;
	}
	fprintf(out, "%.1f", value);
}

static void json_color(FILE *out, int32_t color)
{
	char buffer[16];
	snprintf(buffer, sizeof(buffer), "#%06x", (unsigned)color & 0xffffffu);
	json_string(out, buffer);
}

static int stadiums_equal(const struct hbr_stadium *a, const struct hbr_stadium *b)
{
	/* El parser pone a cero la estructura; comparar bytes también considera
	 * iguales los campos NaN que algunos mapas antiguos guardan sin valor. */
	return memcmp(a, b, sizeof(*a)) == 0;
}

static int stadium_index(struct stadium_list *list, const struct hbr_stadium *stadium)
{
	size_t i;
	for (i = 0; i < list->count; ++i)
		if (stadiums_equal(&list->items[i], stadium))
			return (int)i;
	if (list->count >= MAX_EXPORT_STADIUMS)
		return -1;
	if (list->count == list->capacity) {
		size_t next = list->capacity ? list->capacity * 2 : 2;
		struct hbr_stadium *items = realloc(list->items, next * sizeof(*items));
		if (items == NULL)
			return -1;
		list->items = items;
		list->capacity = next;
	}
	list->items[list->count] = *stadium;
	return (int)list->count++;
}

static int name_index(struct name_list *list, uint32_t id, const char *name, enum hbr_team team)
{
	size_t i;
	for (i = 0; i < list->count; ++i) {
		if (list->items[i].id == id) {
			if (name && name[0]) {
				snprintf(list->items[i].name, sizeof(list->items[i].name), "%s", name);
				list->items[i].team = team;
			}
			return (int)i;
		}
	}
	if (list->count == list->capacity) {
		size_t next = list->capacity ? list->capacity * 2 : 32;
		struct name_entry *items = realloc(list->items, next * sizeof(*items));
		if (items == NULL)
			return -1;
		list->items = items;
		list->capacity = next;
	}
	list->items[list->count].id = id;
	snprintf(list->items[list->count].name, sizeof(list->items[list->count].name), "%s",
			name ? name : "");
	list->items[list->count].team = team;
	return (int)list->count++;
}

static void write_stadium(FILE *out, const struct hbr_stadium *st)
{
	int i;
	const char *bg_type = st->bg_type == 1 ? "grass" : (st->bg_type == 2 ? "hockey" : "none");
	fputc('{', out);
	fputs("\"name\":", out); json_string(out, st->name);
	fputs(",\"w\":", out); json_number(out, st->bg_width);
	fputs(",\"h\":", out); json_number(out, st->bg_height);
	fputs(",\"width\":", out); json_number(out, st->camera_width);
	fputs(",\"height\":", out); json_number(out, st->camera_height);
	fputs(",\"r\":", out); json_number(out, st->bg_kickoff_radius);
	fputs(",\"bg\":{\"type\":", out); json_string(out, bg_type);
	fputs(",\"width\":", out); json_number(out, st->bg_width);
	fputs(",\"height\":", out); json_number(out, st->bg_height);
	fputs(",\"color\":", out); json_color(out, (int32_t)st->bg_color);
	fputs(",\"kickOffRadius\":", out); json_number(out, st->bg_kickoff_radius);
	fputs(",\"cornerRadius\":", out); json_number(out, st->bg_corner_radius);
	fputs(",\"goalLine\":", out); json_number(out, st->bg_goal_line);
	fputs("},\"segments\":[", out);
	{
		int first = 1;
		for (i = 0; i < st->n_segments; ++i) {
			const struct hbr_segment *seg = &st->segments[i];
			if (!seg->vis || seg->v0 < 0 || seg->v1 < 0 ||
					seg->v0 >= st->n_vertexes || seg->v1 >= st->n_vertexes)
				continue;
			if (!first) fputc(',', out);
			first = 0;
			fputc('[', out);
			json_number(out, st->vertexes[seg->v0].x);
			fputc(',', out); json_number(out, st->vertexes[seg->v0].y);
			fputc(',', out); json_number(out, st->vertexes[seg->v1].x);
			fputc(',', out); json_number(out, st->vertexes[seg->v1].y);
			fputc(',', out);
			if (isfinite(seg->curve_dist)) json_number(out, seg->curve_dist);
			else fputs("0", out);
			fputc(',', out); json_color(out, seg->color);
			fprintf(out, ",%u,%u,", seg->c_mask, seg->c_group);
			json_number(out, seg->b_coef);
			fputc(']', out);
		}
	}
	fputs("],\"collisionSegments\":[", out);
	{
		int first = 1;
		for (i = 0; i < st->n_segments; ++i) {
			const struct hbr_segment *seg = &st->segments[i];
			if (seg->v0 < 0 || seg->v1 < 0 ||
					seg->v0 >= st->n_vertexes || seg->v1 >= st->n_vertexes)
				continue;
			if (!first) fputc(',', out);
			first = 0;
			fputc('[', out);
			json_number(out, st->vertexes[seg->v0].x);
			fputc(',', out); json_number(out, st->vertexes[seg->v0].y);
			fputc(',', out); json_number(out, st->vertexes[seg->v1].x);
			fputc(',', out); json_number(out, st->vertexes[seg->v1].y);
			fputc(',', out);
			if (isfinite(seg->curve_dist)) json_number(out, seg->curve_dist);
			else fputs("0", out);
			fprintf(out, ",%u,%u,", seg->c_mask, seg->c_group);
			json_number(out, seg->b_coef);
			fputc(']', out);
		}
	}
	fputs("],\"vertices\":[", out);
	for (i = 0; i < st->n_vertexes; ++i) {
		const struct hbr_vertex *v = &st->vertexes[i];
		if (i) fputc(',', out);
		fputc('[', out);
		json_number(out, v->x); fputc(',', out);
		json_number(out, v->y); fputc(',', out);
		json_number(out, v->b_coef);
		fprintf(out, ",%u,%u]", v->c_mask, v->c_group);
	}
	fputs("],\"planes\":[", out);
	for (i = 0; i < st->n_planes; ++i) {
		const struct hbr_plane *pl = &st->planes[i];
		if (i) fputc(',', out);
		fputc('[', out);
		json_number(out, pl->normal.x); fputc(',', out);
		json_number(out, pl->normal.y); fputc(',', out);
		json_number(out, pl->dist); fputc(',', out);
		json_number(out, pl->b_coef);
		fprintf(out, ",%u,%u]", pl->c_mask, pl->c_group);
	}
	fputs("]}", out);
}

static void write_ball_disc(FILE *out, const struct hbr_disc *d)
{
	fputc('[', out);
	json_frame_number(out, d->pos.x); fputc(',', out);
	json_frame_number(out, d->pos.y); fputc(',', out);
	json_frame_number(out, d->radius); fputc(',', out);
	json_color(out, d->color);
	fputc(',', out); json_number(out, d->speed.x);
	fputc(',', out); json_number(out, d->speed.y);
	fputc(',', out); json_number(out, d->damping);
	fputc(',', out); json_number(out, d->b_coef);
	fputc(',', out); json_number(out, d->inv_mass);
	fprintf(out, ",%u,%u,0,0]", d->c_mask, d->c_group);
}

static void write_frame(FILE *out, uint32_t frame, int stadium_id, const struct hbr_game *g,
		struct name_list *names)
{
	int i, first;
	int owned[HBR_MAX_DISCS];
	memset(owned, 0, sizeof(owned));

	fprintf(out, "{\"tick\":%u,\"gameClockTicks\":%u,\"s\":%d,\"d\":[", frame,
			(uint32_t)(g->match_timer * 60.0 + 0.5), stadium_id);
	first = 1;
	if (g->sim_active && g->ball_index >= 0 && g->ball_index < g->n_discs) {
		write_ball_disc(out, &g->discs[g->ball_index]);
		first = 0;
		owned[g->ball_index] = 1;
	}
	if (g->sim_active) {
		for (i = 0; i < g->n_players; ++i) {
			const struct hbr_player *p = &g->players[i];
			if (p->disc_index >= 0 && p->disc_index < g->n_discs)
				owned[p->disc_index] = 1;
		}
		for (i = 0; i < g->n_discs; ++i) {
			if (owned[i]) continue;
			if (!first) fputc(',', out);
			first = 0;
			write_ball_disc(out, &g->discs[i]);
		}
	}
	fputs("],\"p\":[", out);
	first = 1;
	for (i = 0; i < g->n_players; ++i) {
		const struct hbr_player *p = &g->players[i];
		const struct hbr_disc *d;
		int team;
		if (!g->sim_active || p->disc_index < 0 || p->disc_index >= g->n_discs)
			continue;
		d = &g->discs[p->disc_index];
		team = p->team == HBR_RED ? 1 : (p->team == HBR_BLUE ? 2 : 0);
		name_index(names, p->owner_id, p->name, p->team);
		if (!first) fputc(',', out);
		first = 0;
		fputc('[', out);
		fprintf(out, "%u,", p->owner_id);
		json_frame_number(out, d->pos.x); fputc(',', out);
		json_frame_number(out, d->pos.y); fputc(',', out);
		fprintf(out, "%d,", team);
		json_frame_number(out, d->radius);
		fputc(',', out); json_number(out, d->speed.x);
		fputc(',', out); json_number(out, d->speed.y);
		fputc(',', out); json_number(out, d->damping);
		fputc(',', out); json_number(out, d->b_coef);
		fputc(',', out); json_number(out, d->inv_mass);
		fputs(",\"\",", out); json_string(out, p->avatar);
		fprintf(out, ",%d,%u,%u,0,0]", p->number, d->c_mask, d->c_group);
	}
	fputs("]}", out);
}

static void write_names_and_players(FILE *out, const struct name_list *names)
{
	size_t i;
	int first = 1;
	fputs("\"names\":{", out);
	for (i = 0; i < names->count; ++i) {
		if (!first) fputc(',', out);
		first = 0;
		fprintf(out, "\"%u\":", names->items[i].id);
		json_string(out, names->items[i].name);
	}
	fputs("},\"players\":[", out);
	for (i = 0; i < names->count; ++i) {
		if (i) fputc(',', out);
		fputs("{\"id\":", out);
		fprintf(out, "%u", names->items[i].id);
		fputs(",\"name\":", out); json_string(out, names->items[i].name);
		fputs(",\"team\":", out);
		json_string(out, names->items[i].team == HBR_RED ? "Red" :
				(names->items[i].team == HBR_BLUE ? "Blue" : "Unknown"));
		fputc('}', out);
	}
	fputc(']', out);
}

int main(int argc, char **argv)
{
	struct hbr_replay *replay;
	const struct hbr_game *game;
	const struct hbr_goal_timestamp *goals;
	const struct hbr_chat *chat;
	const struct hbr_audit_event *audit;
	const uint32_t *starts;
	size_t goal_count, chat_count, audit_count, start_count, i;
	struct stadium_list stadiums = {0};
	struct name_list names = {0};
	uint32_t total, frame, every;
	int initial_red, initial_blue;
	int stadium_id;
	const char *error = NULL;

	if (argc != 2) {
		fprintf(stderr, "uso: hbr-export <archivo.hbr>\n");
		return 2;
	}
	replay = hbr_open(argv[1], &error);
	if (replay == NULL) {
		fprintf(stderr, "%s\n", error ? error : "no se pudo abrir el replay");
		return 1;
	}
	setvbuf(stdout, NULL, _IOFBF, 1 << 20);

	game = hbr_game_state(replay);
	initial_red = game->red_score;
	initial_blue = game->blue_score;
	total = hbr_total_frames(replay);
	every = 2;
	while (total / every > MAX_EXPORT_FRAMES)
		every *= 2;
	goals = hbr_goal_timestamps(replay, &goal_count);
	chat = hbr_chat_messages(replay, &chat_count);
	audit = hbr_audit_events(replay, &audit_count);
	starts = hbr_match_starts(replay, &start_count);

	fputs("{\"format\":\"HBR\",\"version\":", stdout);
	fprintf(stdout, "%u", hbr_version(replay));
	fputs(",\"every\":", stdout);
	fprintf(stdout, "%u", every);
	fputs(",\"totalFrames\":", stdout);
	fprintf(stdout, "%u", total);
	fputs(",\"roomName\":", stdout); json_string(stdout, game->room_name);
	fputs(",\"initialScore\":[", stdout);
	fprintf(stdout, "%d,%d", initial_red, initial_blue);
	fputs("],\"matchStarts\":[", stdout);
	for (i = 0; i < start_count; ++i) {
		if (i) fputc(',', stdout);
		fprintf(stdout, "%u", starts[i]);
	}
	fputs("],\"goals\":[", stdout);
	for (i = 0; i < goal_count; ++i) {
		if (i) fputc(',', stdout);
		fprintf(stdout, "{\"frame\":%u,\"gameTicks\":%u,\"team\":\"%s\",\"scorer\":",
				goals[i].frame, goals[i].game_ticks,
				goals[i].team == HBR_RED ? "Red" : "Blue");
		json_string(stdout, goals[i].scorer_name);
		fputs(",\"scorerTeam\":", stdout);
		json_string(stdout, goals[i].scorer_team == HBR_RED ? "Red" :
				(goals[i].scorer_team == HBR_BLUE ? "Blue" : "Unknown"));
		fprintf(stdout, ",\"scorerId\":%u,\"ownGoal\":%s}",
				goals[i].scorer_id, goals[i].own_goal ? "true" : "false");
	}
	fputs("],\"chat\":[", stdout);
	for (i = 0; i < chat_count; ++i) {
		if (i) fputc(',', stdout);
		fputs("{\"tick\":", stdout);
		fprintf(stdout, "%u", chat[i].frame);
		fputs(",\"kind\":", stdout); json_string(stdout, chat[i].name[0] ? "player" : "info");
		fputs(",\"name\":", stdout); json_string(stdout, chat[i].name[0] ? chat[i].name : "Sistema");
		fputs(",\"playerName\":", stdout); json_string(stdout, chat[i].name);
		fputs(",\"message\":", stdout); json_string(stdout, chat[i].text);
		fputs(",\"text\":", stdout);
		if (chat[i].name[0]) {
			char line[320];
			snprintf(line, sizeof(line), "[chat] %s: %s", chat[i].name, chat[i].text);
			json_string(stdout, line);
		} else {
			json_string(stdout, chat[i].text);
		}
		fputs("}", stdout);
	}
	fputs("],\"roomEvents\":[", stdout);
	for (i = 0; i < audit_count; ++i) {
		const struct hbr_audit_event *ev = &audit[i];
		const char *kind = ev->kind == HBR_AUDIT_JOIN ? "join"
				: ev->kind == HBR_AUDIT_QUIT ? "quit"
				: ev->kind == HBR_AUDIT_KICK ? "kick"
				: ev->kind == HBR_AUDIT_BAN ? "ban"
				: ev->kind == HBR_AUDIT_ADMIN ? "admin"
				: ev->kind == HBR_AUDIT_TEAM ? "team" : "pause";
		if (i) fputc(',', stdout);
		fputs("{\"tick\":", stdout);
		fprintf(stdout, "%u", ev->frame);
		fputs(",\"kind\":", stdout); json_string(stdout, kind);
		fputs(",\"name\":", stdout); json_string(stdout, ev->name);
		fprintf(stdout, ",\"playerId\":%u", ev->player_id);
		fputs(",\"actorName\":", stdout); json_string(stdout, ev->actor_name);
		fputs(",\"reason\":", stdout); json_string(stdout, ev->reason);
		if (ev->kind == HBR_AUDIT_ADMIN) {
			fputs(",\"action\":", stdout);
			json_string(stdout, ev->value ? "grant" : "remove");
		}
		if (ev->kind == HBR_AUDIT_TEAM) {
			fputs(",\"team\":", stdout);
			json_string(stdout, ev->team == 1 ? "Red" : (ev->team == 2 ? "Blue" : "Spectators"));
		}
		if (ev->kind == HBR_AUDIT_PAUSE) {
			fprintf(stdout, ",\"paused\":%s", ev->value ? "true" : "false");
		}
		fputs("}", stdout);
	}
	fputs("],\"frames\":[", stdout);

	frame = 0;
	for (;;) {
		const struct hbr_game *current = hbr_game_state(replay);
		if ((frame % every) == 0) {
			stadium_id = stadium_index(&stadiums, &current->stadium);
			if (stadium_id < 0) {
				fprintf(stderr, "demasiados estadios distintos en el replay\n");
				hbr_close(replay);
				return 1;
			}
			if (frame) fputc(',', stdout);
			write_frame(stdout, frame, stadium_id, current, &names);
		}
		if (!hbr_step(replay))
			break;
		frame++;
	}
	fputs("],", stdout);

	fputs("\"stadiums\":[", stdout);
	for (i = 0; i < stadiums.count; ++i) {
		if (i) fputc(',', stdout);
		write_stadium(stdout, &stadiums.items[i]);
	}
	fputs("],", stdout);

	write_names_and_players(stdout, &names);

	game = hbr_game_state(replay);
	fputs(",\"finalScore\":[", stdout);
	fprintf(stdout, "%d,%d", game->red_score, game->blue_score);
	fputs("]}", stdout);
	fputc('\n', stdout);

	free(stadiums.items);
	free(names.items);
	hbr_close(replay);
	return 0;
}
