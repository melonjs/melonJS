/**
 * Raptor Rush: what the raptor meets, laid out ahead of it as it runs. It all
 * comes from pools: what is behind goes back to its own, to be sent ahead again.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import {
	type Color,
	Container,
	createPool,
	math,
	type Pool,
	type Renderable,
} from "melonjs";
import { Alien } from "../entities/Alien";
import { Bolt } from "../entities/Bolt";
import { Coin } from "../entities/Coin";
import { OBSTACLES, Obstacle, type ObstacleName } from "../entities/Obstacle";
import type { Raptor } from "../entities/Raptor";

/** how far ahead things are placed: the camera sees up to 2800 of the lane */
const AHEAD = 3500;
/** how far behind they are out of sight */
const BEHIND = 1100;
/** the free run at the start: nothing is placed where it can be seen */
const RUN_UP = 2900;

/** the time between two things to jump over, in frames at 60 a second */
const LONGEST_GAP = 105;
const SHORTEST_GAP = 66;

const COIN_SPACING = 130;
const LOW = -100;
/** how high the arc of coins over an obstacle is */
const ARC_HEIGHT = 330;

/** Make a pool, with as many as a run needs: none is made as it goes. */
const stock = <T extends Renderable>(count: number, make: () => T) => {
	const pool = createPool<T, []>(() => {
		return { instance: make() };
	});
	const all = Array.from({ length: count }, () => {
		return pool.get();
	});
	for (const thing of all) {
		pool.release(thing);
	}
	return pool;
};

export class Course extends Container {
	private readonly obstacles: Pool<Obstacle, []>[];
	private readonly aliens: Pool<Alien, []>;
	private readonly bolts: Pool<Bolt, []>;
	private readonly coins: Pool<Coin, []>;
	/** where the next thing goes */
	private frontier = 0;
	private sent = 0;

	constructor(
		private readonly on: {
			hit: () => void;
			stomp: (alien: Alien) => void;
			shot: (bolt: Bolt) => void;
			coin: (coin: Coin) => void;
		},
	) {
		super();
		this.name = "course";
		this.obstacles = (Object.keys(OBSTACLES) as ObstacleName[]).map((kind) => {
			return stock(5, () => {
				const obstacle = new Obstacle(kind);
				obstacle.onHit = on.hit;
				return obstacle;
			});
		});
		this.aliens = stock(5, () => {
			const alien = new Alien();
			alien.onHit = on.hit;
			alien.onStomped = on.stomp;
			return alien;
		});
		this.bolts = stock(2, () => {
			const bolt = new Bolt();
			bolt.onHit = on.hit;
			return bolt;
		});
		this.coins = stock(40, () => {
			const coin = new Coin();
			coin.onTaken = () => {
				on.coin(coin);
				this.removeChild(coin);
			};
			return coin;
		});
	}

	/** Light the characters on the course as the time of the day has it. */
	tintCharacters(color: Color) {
		for (const character of [
			...this.getChildByType(Alien),
			...this.getChildByType(Coin),
		]) {
			character.tint.copy(color);
		}
	}

	/** The run is over: nothing moves on through the raptor. */
	stop() {
		for (const alien of this.getChildByType(Alien)) {
			alien.celebrate();
		}
		for (const bolt of this.getChildByType(Bolt)) {
			this.removeChild(bolt);
		}
	}

	/** Take everything away, for a run that starts from here. */
	clear(x: number) {
		this.reset();
		this.frontier = x + RUN_UP;
		this.sent = 0;
	}

	/** Go along with the raptor: what is behind goes, what is next comes. */
	follow({ pos, speed }: Raptor) {
		for (const thing of [...this.getChildren()]) {
			if (thing.pos.x < pos.x - BEHIND) {
				this.removeChild(thing);
			}
		}
		while (this.frontier < pos.x + AHEAD) {
			this.lay(this.frontier, speed);
			// the faster it goes, the longer the gaps, but not in time
			const ease = 1 / (1 + this.sent / 25);
			const gap = math.lerp(SHORTEST_GAP, LONGEST_GAP, ease);
			this.frontier += speed * gap * math.randomFloat(0.9, 1.35);
			this.sent++;
		}
		for (const alien of this.getChildByType(Alien)) {
			if (alien.shootsAt(pos.x)) {
				const bolt = this.send(this.bolts, alien.pos.x);
				bolt.fly();
				this.on.shot(bolt);
			}
		}
	}

	/** Take one from a pool, and stand it there. */
	private send<T extends Renderable>(pool: Pool<T, []>, x: number) {
		const thing = pool.get();
		thing.pos.x = x;
		this.addChild(thing, 0);
		return thing;
	}

	private lay(x: number, speed: number) {
		const roll = Math.random();
		if (this.sent > 2 && roll < 0.24) {
			this.sendAlien(x);
		} else if (roll < 0.4) {
			this.layCoins(x, 6);
		} else {
			this.sendObstacle(x);
			// some have a second one close behind, to clear in the same jump
			if (this.sent > 12 && roll > 0.82) {
				this.sendObstacle(x + 180);
			}
			if (roll < 0.75) {
				this.layArc(x, speed);
			}
		}
	}

	private sendObstacle(x: number) {
		this.send(this.obstacles[math.random(0, this.obstacles.length)], x);
	}

	private sendAlien(x: number) {
		// it comes to meet the raptor, or its bolt does
		const alien = this.send(this.aliens, x + 700);
		const armed = this.sent > 5 && Math.random() < 0.5;
		alien.run(armed);
		if (armed) {
			// it runs on for a while: leave it the room
			this.frontier += 700;
		}
	}

	private layCoin(x: number, y: number) {
		this.send(this.coins, x).pos.y = y;
	}

	private layCoins(x: number, count: number) {
		for (let i = 0; i < count; i++) {
			this.layCoin(x + i * COIN_SPACING, LOW);
		}
	}

	/** Coins along the jump that clears an obstacle. */
	private layArc(x: number, speed: number) {
		const count = 5;
		const reach = speed * 26;
		for (let i = 0; i < count; i++) {
			const share = (i / (count - 1)) * 2 - 1;
			this.layCoin(
				x + share * reach * 0.7,
				LOW - ARC_HEIGHT * (1 - (share * 0.7) ** 2),
			);
		}
	}
}
