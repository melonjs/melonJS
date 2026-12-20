// a file imported for its address, which the test server works out
declare module "*?url" {
	const url: string;
	export default url;
}
