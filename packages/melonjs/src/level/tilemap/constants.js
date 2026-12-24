// The bits of a global tile id (gid) that say how the tile is flipped, as a
// 32-bit id carries them: across, down, and along its diagonal (on a
// hexagonal map, where no tile is flipped that way, a rotation of 60°
// clockwise). Tiled's own encoding, kept for every tile layer.
export const GID_FLIP_H = 0x80000000;
export const GID_FLIP_V = 0x40000000;
export const GID_FLIP_AD = 0x20000000;
// Tiled's fourth flag: a rotation of 120° clockwise on a hexagonal map,
// unused (and to be cleared) on any other. Never part of the tile id.
export const GID_ROTATE_120 = 0x10000000;
// what is left of a gid once its flip and rotation bits are cleared: the
// tile itself
export const GID_MASK = ~(
	GID_FLIP_H |
	GID_FLIP_V |
	GID_FLIP_AD |
	GID_ROTATE_120
);

// The same flags packed in the low bits: what a tile layer stores beside each
// cell's tile id, and what a placed tile carries. The fourth is only ever set
// in a hexagonal layer.
export const FLIP_H_BIT = 1 << 0;
export const FLIP_V_BIT = 1 << 1;
export const FLIP_AD_BIT = 1 << 2;
export const ROTATE_120_BIT = 1 << 3;

// what the name of a level's collision layer contains, in any case
export const COLLISION_GROUP = "collision";
