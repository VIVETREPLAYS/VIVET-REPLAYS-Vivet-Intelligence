#pragma once

#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

#define HBR_MAX_VERTEXES 256
#define HBR_MAX_SEGMENTS 256
#define HBR_MAX_PLANES   256
#define HBR_MAX_GOALS    64
#define HBR_MAX_SPAWN_DISCS 256
#define HBR_MAX_DISCS    512
#define HBR_MAX_PLAYERS  64
#define HBR_MAX_AVATAR   8192

// Team ids: 0 = spectator, 1 = red, 2 = blue.
enum hbr_team { HBR_SPEC = 0, HBR_RED = 1, HBR_BLUE = 2 };

enum hbr_bg_type { HBR_BG_NONE = 0, HBR_BG_GRASS = 1, HBR_BG_HOCKEY = 2 };

struct hbr_goal_timestamp {
	uint32_t frame;
	// Reloj real de juego en ticks de 60 Hz. No incluye saques ni pausas.
	uint32_t game_ticks;
	enum hbr_team team;
	// Autor real: último jugador que tocó o disparó al balón. El equipo
	// beneficiario sigue siendo `team`; el autor puede ser el equipo rival.
	uint32_t scorer_id;
	char scorer_name[64];
	enum hbr_team scorer_team;
	bool own_goal;
};

struct hbr_chat {
	uint32_t frame;
	char name[64];
	char text[192];
};

typedef struct { double x, y; } hbr_vec;

struct hbr_disc {
	hbr_vec pos, speed;
	double radius, b_coef, inv_mass, damping;
	int32_t color;
	uint32_t c_mask, c_group;
	uint32_t owner_id; // id estable del jugador dueño (con has_owner)
	bool has_owner;
};

struct hbr_vertex {
	double x, y, b_coef;
	uint32_t c_mask, c_group;
};

struct hbr_segment {
	int v0, v1;
	double b_coef;
	uint32_t c_mask, c_group;
	double curve_dist;
	bool vis;
	int32_t color;
};

struct hbr_plane {
	hbr_vec normal;
	double dist, b_coef;
	uint32_t c_mask, c_group;
};

struct hbr_goal {
	hbr_vec p0, p1;
	enum hbr_team team;
};

struct hbr_player_physics {
	double b_coef, inv_mass, damping, acceleration;
	double kicking_acceleration, kicking_damping, kick_strength;
};

struct hbr_disc_spawn {
	hbr_vec pos, speed;
	double radius, b_coef, inv_mass, damping;
	uint32_t color, c_mask, c_group;
};

struct hbr_stadium {
	char name[256];
	uint8_t bg_type;
	double bg_width, bg_height, bg_kickoff_radius, bg_corner_radius, bg_goal_line;
	uint32_t bg_color;
	double camera_width, camera_height, spawn_distance;
	struct hbr_vertex vertexes[HBR_MAX_VERTEXES]; int n_vertexes;
	struct hbr_segment segments[HBR_MAX_SEGMENTS]; int n_segments;
	struct hbr_plane planes[HBR_MAX_PLANES]; int n_planes;
	struct hbr_goal goals[HBR_MAX_GOALS]; int n_goals;
	struct hbr_disc_spawn discs[HBR_MAX_SPAWN_DISCS]; int n_discs;
	struct hbr_player_physics player_physics;
	struct hbr_disc_spawn ball_physics;
	int default_id;        // -1 for a custom stadium, else 0..9
};

struct hbr_player {
	uint32_t owner_id;
	char name[64];
	bool admin, auto_kick, desync;
	enum hbr_team team;
	int number;
	int32_t input;
	int disc_index;        // index into game->discs, or -1 when no disc
	char avatar[HBR_MAX_AVATAR];
};

struct hbr_game {
	char room_name[256];
	bool teams_locked;
	int score_limit, time_limit;
	int rules_state_timer;
	int rules_state;       // 0 kickoff, 1 playing, 2 goal-pause, 3 end
	enum hbr_team kick_off_team;
	hbr_vec old_ball_pos;
	int red_score, blue_score;
	double match_timer;
	int pause_timer;
	struct hbr_stadium stadium;

	bool sim_active;
	struct hbr_disc discs[HBR_MAX_DISCS]; int n_discs;
	int ball_index;

	// Último jugador que tocó o disparó el balón. Se guardan id, nombre y
	// equipo para que un jugador expulsado no invalide la atribución.
	uint32_t last_touch_owner_id;
	char last_touch_name[64];
	enum hbr_team last_touch_team;
	// Autor y clasificación del último gol, leídos al registrar el timestamp.
	uint32_t last_goal_scorer_id;
	char last_goal_scorer_name[64];
	enum hbr_team last_goal_scorer_team;
	bool last_goal_own;

	struct hbr_player players[HBR_MAX_PLAYERS]; int n_players;
};

struct hbr_replay; // opaque

// Opens and fully parses a .hbr replay. Returns NULL on failure; on success
// *err (if non-NULL) is left untouched, otherwise it points at a static reason
// string. Built-in stadiums (id 0..9) are reconstructed from the generated
// geometry table bundled with this reader.
struct hbr_replay *hbr_open(const char *path, const char **err);

// Version number stored in the .hbr header.
uint32_t hbr_version(const struct hbr_replay *r);

// Total number of playback frames in the replay.
uint32_t hbr_total_frames(const struct hbr_replay *r);

// The current playback frame (0-based; starts at 0, ends at hbr_total_frames).
uint32_t hbr_current_frame(const struct hbr_replay *r);

// Read-only access to the live game state at the current frame.
const struct hbr_game *hbr_game_state(const struct hbr_replay *r);

// Advances the simulation by exactly one frame (applies that frame's actions,
// then steps the physics). Returns 1 when a frame was advanced, 0 when the
// replay is already at the end.
int hbr_step(struct hbr_replay *r);

// Seeks to an absolute frame. Forward seeks step from the current frame; backward
// seeks reset to the initial state and re-simulate. The simulation is not
// rewindable, so this re-runs physics from the start for backward jumps.
void hbr_seek(struct hbr_replay *r, uint32_t frame);

// Goal timestamps (frame and scoring team), computed once when the replay is
// opened by simulating it through. *count receives the number of entries.
const struct hbr_goal_timestamp *hbr_goal_timestamps(const struct hbr_replay *r,
		size_t *count);

// Frames at which a match starts, also computed when the replay is opened.
const uint32_t *hbr_match_starts(const struct hbr_replay *r, size_t *count);

// Chat messages (frame, sender name, text), in chronological order, collected
// when the replay is opened. *count receives the number of entries.
const struct hbr_chat *hbr_chat_messages(const struct hbr_replay *r, size_t *count);

// Acciones de sala auditables (entradas, salidas, expulsiones, baneos,
// administradores, cambios de equipo y pausas), en orden cronológico.
enum hbr_audit_kind {
	HBR_AUDIT_JOIN = 0,
	HBR_AUDIT_QUIT = 1,
	HBR_AUDIT_KICK = 2,
	HBR_AUDIT_BAN = 3,
	HBR_AUDIT_ADMIN = 4,
	HBR_AUDIT_TEAM = 5,
	HBR_AUDIT_PAUSE = 6
};
struct hbr_audit_event {
	uint32_t frame;
	int kind;
	uint32_t player_id;
	char name[64];
	char actor_name[64];
	int value;          // admin concedido (1/0) o pausado (1/0)
	int team;           // 0 espectadores, 1 rojo, 2 azul
	char reason[64];
};
const struct hbr_audit_event *hbr_audit_events(const struct hbr_replay *r,
		size_t *count);

// Computes the arc center and radius of a curved segment. Returns false for a
// straight segment (in which case the outputs are untouched).
bool hbr_segment_arc(const struct hbr_stadium *s, const struct hbr_segment *seg,
		double *out_cx, double *out_cy, double *out_radius);

void hbr_close(struct hbr_replay *r);

#ifdef __cplusplus
}
#endif
