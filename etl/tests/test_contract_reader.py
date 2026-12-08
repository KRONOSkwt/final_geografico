import unittest
import contract_reader as reader

from contract_reader import read_bui1, read_elevations, read_idx1, read_triangle_ids


# Literal wire bytes, independent of the ETL serializers.
IDX = bytes.fromhex(
    "49445831 02000000 01000000"
    " 01010000 0200 01000000 02010000"
    " 02000000 0100 03000000"
    " 0000c03f 02000000 02010000 03000000"
)
MESH = bytes.fromhex(
    "42554931 03000000 06000000 02000000"
    " 000080bf 00000040 00000000 00000000 00000000 00000000"
    " 00000000 00000000 00000000"
    " 00000000 0000803f 00000000 00000000 0000803f 00000000"
    " 00000000 0000803f 00000000"
    " 00000000 0000803f 0000003f 0000803f 0000803f 00000000"
    " 00000000 01000000 02000000 02000000 01000000 00000000"
)
IDS = bytes.fromhex("01010000 02000000")


def replace(data, offset, hex_bytes):
    value = bytes.fromhex(hex_bytes)
    return data[:offset] + value + data[offset + len(value):]


class BinaryReaderTests(unittest.TestCase):
    def test_elevations(self):
        data = bytes.fromhex("0000803f 000020c0") + bytes(3_686_388) + bytes.fromhex("00004040")
        values = read_elevations(data)
        self.assertEqual((len(values), values[:2], values[-1]), (921_600, (1, -2.5), 3))
        for bad in (data[:-1], data + b"\0", replace(data, 4, "0000807f"),
                    replace(data, 4, "0000c07f")):
            with self.assertRaises(ValueError):
                read_elevations(bad)
        with self.assertRaisesRegex(ValueError, "NoData"):
            read_elevations(data, nodata=-2.5)

    def test_mesh_and_triangle_ids(self):
        mesh = read_bui1(MESH)
        self.assertEqual(mesh.building_count, 2)
        self.assertEqual(mesh.positions, (-1, 2, 0, 0, 0, 0, 0, 0, 0))
        self.assertEqual(mesh.normals, (0, 1, 0) * 3)
        self.assertEqual(mesh.uv_grid, (0, 1, 0.5, 1, 1, 0))
        self.assertEqual(mesh.indices, (0, 1, 2, 2, 1, 0))
        self.assertEqual(read_triangle_ids(IDS, mesh, read_idx1(IDX)), (257, 2))
        for bad in (IDS[:-1], IDS + b"\0", replace(IDS, 0, "00000000"),
                    replace(IDS, 0, "03000000")):
            with self.assertRaises(ValueError):
                read_triangle_ids(bad, mesh, read_idx1(IDX))

    def test_malformed_mesh(self):
        for bad in (MESH[:15], MESH[:-1], MESH + b"\0", replace(MESH, 0, "42554930"),
                    replace(MESH, 4, "ffffffff"), replace(MESH, 8, "05000000")[:-4],
                    replace(MESH, 16, "0000c07f"), replace(MESH, 52, "0000807f"),
                    replace(MESH, 88, "000080bf"), replace(MESH, 92, "0000c07f"),
                    replace(MESH, 112, "03000000")):
            with self.subTest(data=bad.hex()), self.assertRaises(ValueError):
                read_bui1(bad)

    def test_idx_coverage_from_nonfirst_footprint_cell(self):
        idx = read_idx1(IDX)
        self.assertEqual(idx.buildings, {257: (1, 258), 2: (3,)})
        self.assertEqual(idx.population_groups, ((1.5, (258, 3)),))
        covered = {258}
        self.assertEqual(
            [key for key, cells in idx.buildings.items() if covered.intersection(cells)], [257]
        )
        self.assertEqual(sum(weight for weight, cells in idx.population_groups
                             for cell in cells if cell in covered), 1.5)

    def test_idx_allows_shared_population_cells_and_upper_boundary(self):
        data = bytes.fromhex(
            "49445831 00000000 02000000"
            " 00000000 01000000 ff0f0e00"
            " 00000040 01000000 ff0f0e00"
        )
        self.assertEqual(read_idx1(data).population_groups,
                         ((0, (921_599,)), (2, (921_599,))))

    def test_malformed_idx(self):
        # Same IDX1 magic, but a fixed-width (building ID, cell) record without k.
        legacy = bytes.fromhex("49445831 01000000 00000000 01010000 02010000")
        cases = (
            legacy, IDX + b"\0", replace(IDX, 0, "49445830"),
            replace(IDX, 4, "ffffffff"), replace(IDX, 8, "ffffffff"),
            replace(IDX, 12, "00000000"), replace(IDX, 26, "01010000"),
            replace(IDX, 16, "0000"), replace(IDX, 16, "ffff"),
            replace(IDX, 22, "01000000"), replace(IDX, 18, "03010000"),
            replace(IDX, 22, "00100e00"), replace(IDX, 36, "000080bf"),
            replace(IDX, 36, "0000807f"), replace(IDX, 36, "0000c07f"),
            replace(IDX, 40, "00000000"), replace(IDX, 40, "ffffffff"),
            replace(IDX, 48, "02010000"), replace(IDX, 48, "00100e00"),
            *(IDX[:end] for end in range(len(IDX))),
        )
        for bad in cases:
            with self.subTest(data=bad.hex()), self.assertRaises(ValueError):
                read_idx1(bad)


class GridReferenceTests(unittest.TestCase):
    def test_asymmetric_reference(self):
        grid = reader.GridReference(321_234.5, 7_654_321.25)
        corners = (
            (0, 0, 315_240.75, 7_660_315.0, 0),
            (0, 959, 327_228.25, 7_660_315.0, 959),
            (959, 0, 315_240.75, 7_648_327.5, 920_640),
            (959, 959, 327_228.25, 7_648_327.5, 921_599),
            (2, 7, 315_328.25, 7_660_290.0, 1927),
        )
        for row, col, x, y, index in corners:
            self.assertEqual(grid.center(row, col), (x, y))
            self.assertEqual(grid.cell(x, y), (row, col))
            self.assertEqual(grid.index(row, col), index)
        self.assertEqual(grid.local(315_328.25, 7_660_290.0, 1790, 1800),
                         (-5906.25, -10, -5968.75))
        self.assertEqual(grid.uv(315_328.25, 7_660_290.0), (7.5 / 960, 2.5 / 960))

        for x, y, expected in (
            (315_234.5, 7_654_321.25, (480, 0)),  # west inclusive
            (321_234.5, 7_660_321.25, (0, 480)),  # north inclusive
            (327_234.49, 7_654_321.25, (480, 959)),
            (321_234.5, 7_648_321.26, (959, 480)),
            (315_247.0, 7_660_308.75, (1, 1)),
            (315_246.99, 7_660_308.76, (0, 0)),
            (321_234.5, 7_648_321.25, None),  # south exclusive
            (327_234.5, 7_654_321.25, None),  # east exclusive
            (315_234.49, 7_654_321.25, None),
            (321_234.5, 7_660_321.26, None),
            (float("nan"), 7_654_321.25, None),
        ):
            with self.subTest(x=x, y=y):
                self.assertEqual(grid.cell(x, y), expected)
        for row, col in ((-1, 0), (0, -1), (960, 0), (0, 960)):
            with self.assertRaises(ValueError):
                grid.index(row, col)


class ManifestReferenceTests(unittest.TestCase):
    def test_size_hash_and_declared_path(self):
        config = {"path": "spatial_config.json", "size_bytes": 3,
                  "sha256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"}
        dem = {"path": "nested/dem.bin", "size_bytes": 0,
               "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"}
        manifest = {"dataset_id": "fixture", "assets": {"spatial_config.json": config, "dem.bin": dem}}
        blobs = {"spatial_config.json": b"abc", "nested/dem.bin": b""}
        reader.verify_manifest_assets(manifest, blobs)
        for entry, data, error in (
            (config, {**blobs, "spatial_config.json": b"ab"}, "size"),
            (config, {**blobs, "spatial_config.json": b"abd"}, "SHA-256"),
            ({**config, "path": "missing.json"}, blobs, "missing"),
            ({**config, "size_bytes": True}, blobs, "size"),
            ({**config, "sha256": "z" * 64}, blobs, "SHA-256"),
        ):
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                reader.verify_manifest_assets({"assets": {**manifest["assets"], "spatial_config.json": entry}}, data)
        with self.assertRaisesRegex(ValueError, "spatial_config.json"):
            reader.verify_manifest_assets({"assets": {"dem.bin": dem}}, blobs)
