/**
 * Raptor Rush: what stands out of the jungle, the mountains, old bones, and
 * what came from another world.
 *
 * Copyright (C) 2011 - 2026 AltByte Pte Ltd — MIT License.
 */
import { type Container, GLTFModel, math } from "melonjs";
import { GROUND_Y, UNIT } from "../constants";
import { Smoke } from "../fx/Smoke";
import { goRound, layOut, type Row } from "./rows";

const ROWS: Row[] = [
	{
		models: ["ribs", "monolith", "crystals", "monolith"],
		count: 9,
		z: [900, 1700],
		x: [-3400, 7800],
		size: [2, 3.2],
	},
	{
		models: ["mountain", "mountain", "volcano"],
		count: 15,
		z: [4600, 6800],
		x: [-10500, 24000],
		size: [3.6, 6],
	},
];

/** where the mouth of a volcano is, in units of the model */
const CRATER = 4.6;

interface Landmark {
	model: GLTFModel;
	row: Row;
	smoke?: Smoke;
}

export class Landmarks {
	private readonly landmarks: Landmark[];

	constructor(world: Container) {
		this.landmarks = ROWS.flatMap(layOut).map(({ model: name, ...place }) => {
			const model = new GLTFModel(name, {
				scale: UNIT * place.size,
				lit: true,
				shadowGroundY: GROUND_Y,
			});
			model.name = name;
			// the ribs are best seen from the side, the others from anywhere
			const turn = name === "ribs" ? 0.4 : Math.PI;
			model.yaw = math.randomFloat(-turn, turn);
			model.pos.x = place.x;
			world.addChild(model, place.z);
			if (name !== "volcano") {
				return { model, row: place.row };
			}
			const smoke = new Smoke(place.x, GROUND_Y - CRATER * UNIT * place.size);
			world.addChild(smoke, place.z);
			smoke.streamParticles();
			return { model, row: place.row, smoke };
		});
	}

	/** Bring what is behind round to the front. */
	follow(viewX: number) {
		for (const { model, row, smoke } of this.landmarks) {
			model.pos.x = goRound(model.pos.x, row, viewX);
			if (smoke) {
				smoke.pos.x = model.pos.x;
			}
		}
	}
}
