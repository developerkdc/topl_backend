import mongoose from 'mongoose';

const grouping_done_details_schema = new mongoose.Schema(
  {
    grouping_done_date: {
      type: Date,
      required: [true, 'grouping Date is required'],
    },
    issue_for_grouping_unique_identifier: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      // required: [true, 'Issues for smoking unique identifier is required'],
    },
    issue_for_grouping_pallet_number: {
      type: String,
      uppercase: true,
      trim: true,
      default: null,
      // required: [true, 'Issues for smoking pallet number is required'],
    },
    no_of_workers: {
      type: Number,
      required: [true, 'No.of Workers is required '],
    },
    no_of_working_hours: {
      type: Number,
      required: [true, 'No. of Working hours is required'],
    },
    no_of_total_hours: {
      type: Number,
      required: [true, 'No. of Total hours is required'],
    },
    shift: {
      type: String,
      required: [true, 'Shift is required'],
      trim: true,
      uppercase: true,
    },
    isEditable: {
      type: Boolean,
      default: true,
    },
    remark: {
      type: String,
      default: null,
      trim: true,
      uppercase: true,
    },
    issued_date: {
      type: Date,
      default: null,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'Created By Id is required'],
    },
    updated_by: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'Updated By Id is required'],
    },
  },
  {
    timestamps: true,
  }
);

export const grouping_done_details_model = mongoose.model(
  'grouping_done_details',
  grouping_done_details_schema,
  'grouping_done_details'
);

const grouping_done_items_details_schema = new mongoose.Schema(
  {
    grouping_done_other_details_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'grouping done id is required'],
    },
    group_no: {
      type: String,
      uppercase: true,
      trim: true,
      required: [true, 'Group No is required'],
    },
    photo_no: {
      type: String,
      uppercase: true,
      trim: true,
      default: null,
    },
    photo_no_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    item_name: {
      type: String,
      uppercase: true,
      trim: true,
      required: [true, 'Item Name is required'],
    },
    item_name_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'Item Name ID is required'],
    },
    item_sub_category_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'Items Sub-Category Id is required'],
    },
    item_sub_category_name: {
      type: String,
      required: [true, 'Item Sub-Category Name is required'],
      trim: true,
      uppercase: true,
    },
    log_no_code: {
      type: String,
      uppercase: true,
      trim: true,
      required: [true, 'Log No Code is required'],
    },
    length: {
      type: Number,
      default: 0,
      required: [true, 'Length is required'],
    },
    width: {
      type: Number,
      default: 0,
      required: [true, 'Width is required'],
    },
    thickness: {
      type: Number,
      default: 0,
      required: [true, 'Thickness is required'],
    },
    no_of_sheets: {
      type: Number,
      default: 0,
      required: [true, 'No of sheets is required'],
    },
    sqm: {
      type: Number,
      default: 0,
      required: [true, 'SQM is required'],
    },
    available_details: {
      no_of_sheets: {
        type: Number,
        default: function () {
          return this.no_of_sheets;
        },
      },
      sqm: {
        type: Number,
        default: function () {
          return this.sqm;
        },
      },
      amount: {
        type: Number,
        default: function () {
          return this.amount;
        },
      },
    },
    pallet_number: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      // required: [true, 'pallet_number is required'],
    },
    process_id: {
      type: mongoose.Schema.Types.ObjectId,
      // required: [true, 'process id is required'],
    },
    process_name: {
      type: String,
      uppercase: true,
      trim: true,
      // required: [true, 'process name is required'],
    },
    cut_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    cut_name: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
    },
    color_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    color_name: {
      type: String,
      uppercase: true,
      trim: true,
      default: null,
    },
    character_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    character_name: {
      type: String,
      uppercase: true,
      trim: true,
      default: null,
    },
    pattern_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    pattern_name: {
      type: String,
      uppercase: true,
      trim: true,
      default: null,
    },
    series_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'Series ID is required'],
    },
    series_name: {
      type: String,
      uppercase: true,
      trim: true,
      required: [true, 'Series Name is required'],
    },
    grade_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      // required: [true, 'Grade ID is required'],
    },
    grade_name: {
      type: String,
      uppercase: true,
      trim: true,
      default: null,
      // required: [true, 'Grade Name is required'],
    },
    is_damaged: {
      type: Boolean,
      default: false,
    },
    damaged_from_item_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    damage_entries: {
      type: [
        new mongoose.Schema(
          {
            no_of_sheets: {
              type: Number,
              required: [true, 'Damage no of sheets is required'],
            },
            sqm: {
              type: Number,
              required: [true, 'Damage sqm is required'],
            },
            amount: {
              type: Number,
              required: [true, 'Damage amount is required'],
            },
            issued_date: {
              type: Date,
              default: null,
            },
            created_by: {
              type: mongoose.Schema.Types.ObjectId,
              required: [true, 'Created By is required'],
            },
            updated_by: {
              type: mongoose.Schema.Types.ObjectId,
              required: [true, 'Updated By is required'],
            },
          },
          { timestamps: true }
        ),
      ],
      default: [],
    },
    amount: {
      type: Number,
      default: 0,
      required: [true, 'Item Amount is required'],
    },
    amount_factor: {
      type: Number,
      default: 1,
    },
    expense_amount: {
      type: Number,
      default: 0,
    },
    cut_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    cut_name: {
      type: String,
      uppercase: true,
      trim: true,
      default: null,
    },
    remark: {
      type: String,
      default: null,
      trim: true,
      uppercase: true,
    },
    created_by: {
      type: mongoose.Types.ObjectId,
      ref: 'users',
      required: [true, 'Created By is required'],
      trim: true,
    },
    updated_by: {
      type: mongoose.Types.ObjectId,
      ref: 'users',
      required: [true, 'Updated By is required'],
      trim: true,
    },
    issued_date: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

grouping_done_items_details_schema.index({ group_no: -1 }, { unique: true });
grouping_done_items_details_schema.index(
  { group_no: -1, pallet_number: -1 },
  { unique: true }
);

export const grouping_done_items_details_model = mongoose.model(
  'grouping_done_items_details',
  grouping_done_items_details_schema,
  'grouping_done_items_details'
);
