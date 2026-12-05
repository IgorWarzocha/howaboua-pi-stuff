// Pi's local/LAN audio stays 24 kHz; provider inputs can require 16 kHz.
export class Pcm24To16 {
	private pending: number[] = [];
	convert(pcm: Buffer): Buffer {
		if (pcm.length % 2) throw new Error("Incomplete PCM sample");
		const samples = this.pending;
		for (let offset = 0; offset < pcm.length; offset += 2)
			samples.push(pcm.readInt16LE(offset));
		const groups = Math.floor(samples.length / 3);
		const output = Buffer.allocUnsafe(groups * 4);
		for (let group = 0; group < groups; group++) {
			const [a, b, c] = samples.slice(group * 3, group * 3 + 3) as [
				number,
				number,
				number,
			];
			// Area-average each 1.5-sample interval, carrying incomplete groups.
			output.writeInt16LE(Math.round((2 * a + b) / 3), group * 4);
			output.writeInt16LE(Math.round((b + 2 * c) / 3), group * 4 + 2);
		}
		this.pending = samples.slice(groups * 3);
		return output;
	}

	flush(): Buffer {
		// Extend the final sample only to close the last resampling interval.
		const count = this.pending.length;
		if (!count) return Buffer.alloc(0);
		const padding = Buffer.alloc((3 - count) * 2);
		for (let i = 0; i < padding.length; i += 2)
			padding.writeInt16LE(this.pending.at(-1) ?? 0, i);
		return this.convert(padding).subarray(0, count * 2);
	}
}
