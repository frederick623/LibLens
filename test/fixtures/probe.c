extern int fixture_import(int);

int fixture_data = 7;

static int local_increment(int value) {
    return value + 1;
}

int fixture_call(int value) {
    return fixture_import(local_increment(value)) + fixture_data;
}
