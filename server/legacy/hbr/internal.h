#pragma once

#include <math.h>
#include <stdint.h>
#include "hbr.h"

static inline int32_t hbr_to_int32(double d)
{
	double m, mod;
	if (!isfinite(d)) return 0;
	m = trunc(d);
	mod = fmod(m, 4294967296.0);
	if (mod < 0.0) mod += 4294967296.0;
	return (int32_t)(uint32_t)mod;
}

static inline double hbr_sqrt(double s)
{
	int inv = 0;
	int32_t n;
	double g;

	if (s < 1.0) { s = 1.0 / s; inv = 1; }
	n = hbr_to_int32(s);

	if (n > 7) {
		if (n < 32768) {
			if (n < 128) {
				if (n < 32) { n >>= 2; if (n < 4) n++; }
				else n >>= 3;
			} else if (n < 2048) {
				if (n < 512) n >>= 4; else n >>= 5;
			} else if (n < 8096) n >>= 6;
			else n >>= 7;
		} else if (n < 8388608) {
			if (n < 524288) {
				if (n < 131072) n >>= 8; else n >>= 9;
			} else if (n < 2097152) n >>= 10;
			else n >>= 11;
		} else if (n < 134217728) {
			if (n < 33554432) n >>= 12; else n >>= 13;
		} else n >>= 14;
		g = (n + s / n) * 0.5;
	} else if (n < 2) {
		g = s * 0.5 + 0.5;
	} else {
		g = s * 0.25 + 1.0;
	}

	g = (g + s / g) * 0.5;
	g = (g + s / g) * 0.5;
	g = (g + s / g) * 0.5;

	if (inv) g = 1.0 / g;
	return g;
}

enum hbr_action {
	HBR_A_NEW_PLAYER = 0,
	HBR_A_REMOVE_PLAYER = 1,
	HBR_A_CHAT = 2,
	HBR_A_LOGIC_UPDATE = 3,
	HBR_A_START_MATCH = 4,
	HBR_A_STOP_MATCH = 5,
	HBR_A_DISC_MOVE = 6,
	HBR_A_CHANGE_TEAM = 7,
	HBR_A_TEAMS_LOCK = 8,
	HBR_A_GAME_SETTING = 9,
	HBR_A_AVATAR = 10,
	HBR_A_DESYNC = 11,
	HBR_A_ADMIN = 12,
	HBR_A_STADIUM = 13,
	HBR_A_PAUSE = 14,
	HBR_A_PING = 15,
	HBR_A_HANDICAP = 16,
	HBR_A_TEAM_COLORS = 17
};

struct hbr_event {
	uint32_t frame;
	uint32_t sender_id;
	uint8_t type;
	union {
		struct { uint32_t owner_id; bool admin; char name[64]; } new_player;
		struct { uint32_t owner_id; bool has_reason, ban; } remove_player;
		struct { uint8_t input; } disc_move;
		struct { uint32_t player_id; enum hbr_team team; } change_team;
		struct { bool lock; } teams_lock;
		struct { uint8_t setting_id; int32_t value; } game_setting;
		struct { uint32_t player_id; bool admin; } admin;
		struct { struct hbr_stadium *stadium; } stadium;
		struct { bool paused; } pause;
		struct { uint8_t count; uint8_t pings[256]; } ping;
		struct { char text[192]; } chat;
		struct { char *avatar; } avatar;
	};
};

struct hbr_replay {
	struct hb_stream_reader *stream;
	uint32_t version;
	uint32_t total_frames;
	uint32_t start_frame;
	uint32_t current_frame;

	struct hbr_event *events;
	size_t n_events, cap_events;
	size_t next_event;     // index of the next unapplied event

	struct hbr_game game;
	struct hbr_game initial_game;  // snapshot of the header state for rewinds

#define HBR_MAX_GOAL_TS 4096
#define HBR_MAX_MATCH_STARTS 256
	struct hbr_goal_timestamp goals[HBR_MAX_GOAL_TS];
	size_t n_goals;
	uint32_t match_starts[HBR_MAX_MATCH_STARTS];
	size_t n_match_starts;

	struct hbr_chat *chat;
	size_t n_chat;

	struct hbr_audit_event *audit;
	size_t n_audit;
};

// physics.c
void hbr_sim_update(struct hbr_game *g);
void hbr_game_note_touch(struct hbr_game *g, uint32_t owner_id);

// game.c
void hbr_game_update(struct hbr_game *g);
void hbr_apply_event(struct hbr_game *g, const struct hbr_event *ev);
