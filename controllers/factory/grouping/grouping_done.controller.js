import mongoose from 'mongoose';
import catchAsync from '../../../utils/errors/catchAsync.js';
import ApiError from '../../../utils/errors/apiError.js';
import {
  issues_for_grouping_model,
  issues_for_grouping_view_model,
} from '../../../database/schema/factory/grouping/issues_for_grouping.schema.js';
import {
  grouping_done_details_model,
  grouping_done_items_details_model,
} from '../../../database/schema/factory/grouping/grouping_done.schema.js';
import ApiResponse from '../../../utils/ApiResponse.js';
import { DynamicSearch } from '../../../utils/dynamicSearch/dynamic.js';
import { dynamic_filter } from '../../../utils/dymanicFilter.js';
import { StatusCodes } from '../../../utils/constants.js';
import grouping_done_history_model from '../../../database/schema/factory/grouping/grouping_done_history.schema.js';
import issue_for_tapping_model from '../../../database/schema/factory/tapping/issue_for_tapping/issue_for_tapping.schema.js';
import { tapping_done_items_details_model } from '../../../database/schema/factory/tapping/tapping_done/tapping_done.schema.js';
import { issues_for_pressing_model } from '../../../database/schema/factory/pressing/issues_for_pressing/issues_for_pressing.schema.js';
import { createFactoryGroupingDoneExcel } from '../../../config/downloadExcel/Logs/Factory/Grouping/groupingDone.js';
import { createFactoryGroupingDamageExcel } from '../../../config/downloadExcel/Logs/Factory/Grouping/groupingDamage.js';
import { createFactoryGroupingHistoryExcel } from '../../../config/downloadExcel/Logs/Factory/Grouping/groupingHistory.js';
import { sub_category, item_issued_for, order_status, order_item_status } from '../../../database/Utils/constants/constants.js';
import photoModel from '../../../database/schema/masters/photo.schema.js';
import { decorative_order_item_details_model } from '../../../database/schema/order/decorative_order/decorative_order_item_details.schema.js';
import series_product_order_item_details_model from '../../../database/schema/order/series_product_order/series_product_order_item_details.schema.js';
import { getIssueBreakdownForItem } from '../../../utils/getIssueBreakdown.js';
import UserModel from '../../../database/schema/user.schema.js';
import { runOptimizedPaginatedListing } from '../../../utils/pagination/runOptimizedPaginatedListing.js';

const groupingDamageSourceMatch = {
  $match: {
    $or: [
      { 'damage_entries.0': { $exists: true } },
      { is_damaged: true },
    ],
  },
};

const groupingDamageUnwindEntries = {
  $unwind: {
    path: '$damage_entries',
    preserveNullAndEmptyArrays: true,
  },
};

const groupingDamageRowMatch = {
  $match: {
    $or: [
      { 'damage_entries._id': { $exists: true, $ne: null } },
      { is_damaged: true },
    ],
  },
};

const groupingDamageFlattenFields = {
  $addFields: {
    grouping_done_item_id: '$_id',
    revert_id: {
      $ifNull: ['$damage_entries._id', '$_id'],
    },
    no_of_sheets: {
      $ifNull: ['$damage_entries.no_of_sheets', '$no_of_sheets'],
    },
    sqm: { $ifNull: ['$damage_entries.sqm', '$sqm'] },
    amount: { $ifNull: ['$damage_entries.amount', '$amount'] },
    issued_date: {
      $ifNull: ['$damage_entries.issued_date', '$issued_date'],
    },
    created_by: {
      $ifNull: ['$damage_entries.created_by', '$created_by'],
    },
    updated_by: {
      $ifNull: ['$damage_entries.updated_by', '$updated_by'],
    },
    createdAt: {
      $ifNull: ['$damage_entries.createdAt', '$createdAt'],
    },
    updatedAt: {
      $ifNull: ['$damage_entries.updatedAt', '$updatedAt'],
    },
  },
};

const groupingDamageSetListId = {
  $addFields: {
    _id: '$revert_id',
  },
};

const groupingDamageProjectCleanup = {
  $project: {
    damage_entries: 0,
    revert_id: 0,
    is_damaged: 0,
    damaged_from_item_id: 0,
  },
};

export const add_grouping_done = catchAsync(async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const userDetails = req.userDetails;
    const { other_details, items_details } = req.body;
    for (let i of ['other_details', 'items_details']) {
      if (!req.body?.[i]) {
        throw new ApiError(`Please provide ${i} details`, 400);
      }
    }
    if (!Array.isArray(items_details)) {
      throw new ApiError('items_details must be array', 400);
    }
    if (items_details?.length < 0) {
      throw new ApiError('Atleast one items is required', 400);
    }

    // issue for grouping
    const fetch_issue_for_grouping_details =
      await issues_for_grouping_view_model.aggregate([
        {
          $match: {
            _id: {
              unique_identifier: mongoose.Types.ObjectId.createFromHexString(
                other_details?.issue_for_grouping_unique_identifier
              ),
              pallet_number: other_details?.issue_for_grouping_pallet_number,
            },
          },
        },
      ]);

    const fetch_issue_for_grouping_data = fetch_issue_for_grouping_details?.[0];
    if (!fetch_issue_for_grouping_data) {
      throw new ApiError('Issue for grouping data not found', 400);
    }
    if (fetch_issue_for_grouping_data?.is_grouping_done) {
      throw new ApiError(
        'Already created grouping done for this issue for grouping',
        400
      );
    }

    // Other goods details
    const add_other_details_data = await grouping_done_details_model.create(
      [
        {
          ...other_details,
          created_by: userDetails?._id,
          updated_by: userDetails?._id,
        },
      ],
      {
        session,
      }
    );
    const other_details_data = add_other_details_data?.[0];

    if (!other_details_data) {
      throw new ApiError('Failed to add other details', 400);
    }
    const add_other_details_id = other_details_data?._id;

    // item details
    const items_details_data = items_details?.map((item, index) => {
      item.grouping_done_other_details_id = add_other_details_id;
      item.created_by = userDetails?._id;
      item.updated_by = userDetails?._id;
      return item;
    });

    const add_items_details_data =
      await grouping_done_items_details_model.insertMany(items_details_data, {
        session,
      });
    if (add_items_details_data?.length <= 0) {
      throw new ApiError('Failed to add Items details', 400);
    }

    // update photo details
    if (fetch_issue_for_grouping_data?.item_subcategories_details?.type === sub_category.hybrid) {
      for (let item of add_items_details_data) {
        const add_group_photo_hybrid = await photoModel.updateOne({
          _id: item?.photo_no_id,
          photo_number: item?.photo_no,
        }, {
          $push: {
            hybrid_group_no: {
              _id: item?._id,
              group_no: item?.group_no,
            }
          },
          $inc: {
            no_of_sheets: item?.no_of_sheets,
            available_no_of_sheets: item?.available_details?.no_of_sheets
          }
        }, { session });

        if (!add_group_photo_hybrid.acknowledged) {
          throw new ApiError("Failed to add group no to photo for hybrid", StatusCodes.BAD_REQUEST)
        }
      }
    }

    // update issue for grouping issue status
    const unique_identifier =
      other_details_data?.issue_for_grouping_unique_identifier;
    const pallet_number = other_details_data?.issue_for_grouping_pallet_number;
    const update_issue_for_grouping =
      await issues_for_grouping_model.updateMany(
        {
          unique_identifier: unique_identifier,
          pallet_number: pallet_number,
        },
        {
          $set: {
            is_grouping_done: true,
            updated_by: userDetails?._id,
          },
        },
        { runValidators: true, session }
      );

    if (update_issue_for_grouping.matchedCount <= 0) {
      throw new ApiError('Failed to find Issue for grouping', 400);
    }
    if (
      !update_issue_for_grouping.acknowledged ||
      update_issue_for_grouping.modifiedCount <= 0
    ) {
      throw new ApiError('Failed to update Issue for grouping', 400);
    }

    await session.commitTransaction();
    const response = new ApiResponse(201, 'Grouping Done Successfully', {
      other_details: other_details_data,
      items_details: add_items_details_data,
    });

    return res.status(201).json(response);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});

export const edit_grouping_done = catchAsync(async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const userDetails = req.userDetails;
    const { grouping_done_id } = req.params;
    if (!grouping_done_id && !mongoose.isValidObjectId(grouping_done_id)) {
      throw new ApiError('Invalid grouping done id', 400);
    }
    const { other_details, items_details } = req.body;

    for (let i of ['other_details', 'items_details']) {
      if (!req.body?.[i]) {
        throw new ApiError(`Please provide ${i} details`, 400);
      }
    }
    if (!Array.isArray(items_details)) {
      throw new ApiError('items_details must be array', 400);
    }
    if (items_details?.length < 0) {
      throw new ApiError('Atleast one items is required', 400);
    }

    const fetch_other_details_data = await grouping_done_details_model.findOne({
      _id: grouping_done_id,
    });
    if (!fetch_other_details_data) {
      throw new ApiError('Not data found', 400);
    }
    if (!fetch_other_details_data.isEditable) {
      throw new ApiError('Cannot edit grouping done', 400);
    }

    // issue for grouping
    const fetch_issue_for_grouping_details =
      await issues_for_grouping_view_model.aggregate([
        {
          $match: {
            _id: {
              unique_identifier: mongoose.Types.ObjectId.createFromHexString(
                fetch_other_details_data?.issue_for_grouping_unique_identifier?.toString()
              ),
              pallet_number: fetch_other_details_data?.issue_for_grouping_pallet_number,
            },
          },
        },
      ]);

    const fetch_issue_for_grouping_data = fetch_issue_for_grouping_details?.[0];
    if (!fetch_issue_for_grouping_data) {
      throw new ApiError('Issue for grouping data not found', 400);
    }

    // Other goods details
    const { createdAt, updatetAt, ...update_other_details } = other_details;
    const add_other_details_data =
      await grouping_done_details_model.findOneAndUpdate(
        { _id: grouping_done_id },
        {
          $set: {
            ...update_other_details,
            updated_by: userDetails?._id,
          },
        },
        { new: true, runValidators: true, session }
      );

    const other_details_data = add_other_details_data;

    if (!other_details_data) {
      throw new ApiError('Failed to update other details', 400);
    }
    const add_other_details_id = other_details_data?._id;

    const grouping_done_item_details = await grouping_done_items_details_model.find({
      grouping_done_other_details_id: add_other_details_id
    }).session(session).lean();

    // revert photo details
    if (fetch_issue_for_grouping_data?.item_subcategories_details?.type === sub_category.hybrid) {
      for (let item of grouping_done_item_details) {
        const revert_photo_details = await photoModel.updateOne({
          _id: item?.photo_no_id,
          photo_number: item?.photo_no,
        }, {
          $pull: {
            hybrid_group_no: {
              _id: item?._id,
              group_no: item?.group_no,
            }
          },
          $inc: {
            no_of_sheets: -item?.no_of_sheets,
            available_no_of_sheets: -item?.available_details?.no_of_sheets
          }
        }, { session });

        if (!revert_photo_details.acknowledged) {
          throw new ApiError("Failed to revert group no to photo for hybrid", StatusCodes.BAD_REQUEST)
        }
      }
    }

    // item details
    const items_details_data = items_details?.map((item, index) => {
      const available_details = {
        no_of_sheets: item?.no_of_sheets,
        sqm: item?.sqm,
        amount: item?.amount,
      };
      item.available_details = available_details;
      item.grouping_done_other_details_id = add_other_details_id;
      item.created_by = item.created_by ? item.created_by : userDetails?._id;
      item.updated_by = userDetails?._id;
      item.createdAt = item.createdAt ? item.createdAt : new Date();
      item.updatedAt = new Date();
      return item;
    });

    const delete_items_details =
      await grouping_done_items_details_model.deleteMany(
        { grouping_done_other_details_id: add_other_details_id },
        {
          session,
        }
      );

    if (
      !delete_items_details.acknowledged ||
      delete_items_details.deletedCount <= 0
    ) {
      throw new ApiError('Failed to delete items details', 400);
    }

    const add_items_details_data =
      await grouping_done_items_details_model.insertMany(items_details_data, {
        session,
      });
    if (add_items_details_data?.length <= 0) {
      throw new ApiError('Failed to add Items details', 400);
    };

    // update photo details
    if (fetch_issue_for_grouping_data?.item_subcategories_details?.type === sub_category.hybrid) {
      for (let item of add_items_details_data) {
        const add_group_photo_hybrid = await photoModel.updateOne({
          _id: item?.photo_no_id,
          photo_number: item?.photo_no,
        }, {
          $push: {
            hybrid_group_no: {
              _id: item?._id,
              group_no: item?.group_no,
            }
          },
          $inc: {
            no_of_sheets: item?.no_of_sheets,
            available_no_of_sheets: item?.available_details?.no_of_sheets
          }
        }, { session });

        if (!add_group_photo_hybrid.acknowledged) {
          throw new ApiError("Failed to add group no to photo for hybrid", StatusCodes.BAD_REQUEST)
        }
      }
    }

    await session.commitTransaction();
    const response = new ApiResponse(
      201,
      'Grouping Done Updated Successfully',
      {
        other_details: other_details_data,
        items_details: add_items_details_data,
      }
    );

    return res.status(201).json(response);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});

export const fetch_all_grouping_done_items = catchAsync(
  async (req, res, next) => {
    const {
      page = 1,
      sortBy = 'updatedAt',
      sort = 'desc',
      limit = 10,
      search = '',
    } = req.query;
    const {
      string,
      boolean,
      numbers,
      arrayField = [],
    } = req.body?.searchFields || {};

    const filter = req.body?.filter;

    let search_query = {};
    if (search != '' && req?.body?.searchFields) {
      const search_data = DynamicSearch(
        search,
        boolean,
        numbers,
        string,
        arrayField
      );
      if (search_data?.length == 0) {
        return res.status(404).json({
          statusCode: 404,
          status: false,
          data: {
            data: [],
          },
          message: 'Results Not Found',
        });
      }
      search_query = search_data;
    }

    const filterData = dynamic_filter(filter);

    const aggLookupOtherDetails = {
      $lookup: {
        from: 'grouping_done_details',
        localField: 'grouping_done_other_details_id',
        foreignField: '_id',
        as: 'grouping_done_other_details',
      },
    };
    const aggCreatedUserDetails = {
      $lookup: {
        from: 'users',
        localField: 'created_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              first_name: 1,
              last_name: 1,
              user_name: 1,
              user_type: 1,
              email_id: 1,
            },
          },
        ],
        as: 'created_user_details',
      },
    };

    const aggUpdatedUserDetails = {
      $lookup: {
        from: 'users',
        localField: 'updated_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              first_name: 1,
              last_name: 1,
              user_name: 1,
              user_type: 1,
              email_id: 1,
            },
          },
        ],
        as: 'updated_user_details',
      },
    };
    const aggUnwindOtherDetails = {
      $unwind: {
        path: '$grouping_done_other_details',
        preserveNullAndEmptyArrays: true,
      },
    };

    const aggUnwindCreatedUser = {
      $unwind: {
        path: '$created_user_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggUnwindUpdatedUser = {
      $unwind: {
        path: '$updated_user_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const optimizedResult = await runOptimizedPaginatedListing({
      model: grouping_done_items_details_model,
      page,
      limit,
      sortBy,
      sort,
      search,
      searchFields: req.body?.searchFields,
      filterData,
      staticMatch: {
        is_damaged: false,
        'available_details.no_of_sheets': { $gt: 0 },
      },
      joinedFieldConfigs: [
        {
          key: 'grouping_done_other_details',
          prefix: 'grouping_done_other_details.',
          model: grouping_done_details_model,
          localField: 'grouping_done_other_details_id',
          foreignField: '_id',
        },
        {
          key: 'created_user_details',
          prefix: 'created_user_details.',
          model: UserModel,
          localField: 'created_by',
          foreignField: '_id',
        },
        {
          key: 'updated_user_details',
          prefix: 'updated_user_details.',
          model: UserModel,
          localField: 'updated_by',
          foreignField: '_id',
        },
      ],
      hydratePipelineBuilder: (pageIds) => [
        {
          $match: {
            _id: { $in: pageIds },
          },
        },
        aggLookupOtherDetails,
        aggUnwindOtherDetails,
        aggCreatedUserDetails,
        aggUpdatedUserDetails,
        aggUnwindCreatedUser,
        aggUnwindUpdatedUser,
      ],
    });

    if (optimizedResult.searchMiss) {
      return res.status(404).json({
        statusCode: 404,
        status: false,
        data: {
          data: [],
        },
        message: 'Results Not Found',
      });
    }

    const response = new ApiResponse(200, 'Data Fetched Successfully', {
      data: optimizedResult.data,
      totalPages: optimizedResult.totalPages,
    });
    return res.status(200).json(response);
  }
);

export const fetch_all_details_by_grouping_done_id = catchAsync(
  async (req, res, next) => {
    const { id } = req.params;

    if (!id && !mongoose.isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.NOT_FOUND);
    }

    const pipeline = [
      {
        $match: {
          _id: mongoose.Types.ObjectId.createFromHexString(id),
        },
      },
      {
        $lookup: {
          from: 'grouping_done_items_details',
          localField: '_id',
          foreignField: 'grouping_done_other_details_id',
          as: 'grouping_done_items_details',
        },
      },
      {
        $lookup: {
          from: 'issues_for_grouping_views',
          let: {
            unique_identifier: '$issue_for_grouping_unique_identifier',
            pallet_number: '$issue_for_grouping_pallet_number',
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$_id.unique_identifier', '$$unique_identifier'] },
                    { $eq: ['$_id.pallet_number', '$$pallet_number'] },
                  ],
                },
              },
            },
          ],
          as: 'issues_for_grouping',
        },
      },
      {
        $unwind: {
          path: '$issues_for_grouping',
          preserveNullAndEmptyArrays: true,
        },
      },
    ];
    const result = await grouping_done_details_model.aggregate(pipeline);

    const response = new ApiResponse(
      StatusCodes.OK,
      'Details Fetched successfully',
      result?.[0]
    );

    return res.status(StatusCodes.OK).json(response);
  }
);

export const fetch_all_details_by_grouping_done_item_id = catchAsync(
  async (req, res, next) => {
    const { id } = req.params;

    if (!id && !mongoose.isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.NOT_FOUND);
    }

    const pipeline = [
      {
        $match: {
          _id: mongoose.Types.ObjectId.createFromHexString(id),
        },
      },
      {
        $lookup: {
          from: 'item_subcategories',
          localField: 'item_sub_category_id',
          foreignField: '_id',
          pipeline: [
            {
              $project: {
                name: 1,
                type: 1,
              },
            },
          ],
          as: 'item_subcategories_details',
        },
      },
      {
        $unwind: {
          path: '$item_subcategories_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $lookup: {
          from: 'grouping_done_details',
          localField: 'grouping_done_other_details_id',
          foreignField: '_id',
          as: 'grouping_done_other_details',
        },
      },
      {
        $unwind: {
          path: '$grouping_done_other_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      // 1. Veneer Stages
      {
        $lookup: {
          from: 'issue_for_tappings',
          let: { group_no: '$group_no' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$group_no', '$$group_no'] },
                    { $eq: ['$is_tapping_done', false] },
                    { $ne: ['$issued_for', item_issued_for.order] },
                  ],
                },
              },
            },
          ],
          as: 'issue_for_tapping_stock',
        },
      },
      {
        $lookup: {
          from: 'tapping_done_items_details',
          let: { group_no: '$group_no' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$group_no', '$$group_no'] },
                    { $ne: ['$issued_for', item_issued_for.order] },
                  ],
                },
              },
            },
          ],
          as: 'tapping_done_stock',
        },
      },
      {
        $lookup: {
          from: 'issues_for_pressings',
          let: { group_no: '$group_no' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$group_no', '$$group_no'] },
                    { $eq: ['$is_pressing_done', false] },
                    { $ne: ['$issued_for', item_issued_for.order] },
                  ],
                },
              },
            },
          ],
          as: 'issues_for_pressing_stock',
        },
      },
      // 2. Board Stages (Linked via pressing_done_details)
      {
        $lookup: {
          from: 'pressing_done_details',
          let: { group_no: '$group_no' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$group_no', '$$group_no'] },
                    { $ne: ['$issued_for', item_issued_for.order] },
                  ],
                },
              },
            },
            // CNC
            {
              $lookup: {
                from: 'issued_for_cnc_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'cnc_issue',
              },
            },
            {
              $lookup: {
                from: 'cnc_done_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'cnc_done',
              },
            },
            // Color
            {
              $lookup: {
                from: 'issued_for_color_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'color_issue',
              },
            },
            {
              $lookup: {
                from: 'color_done_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'color_done',
              },
            },
            // Bunito
            {
              $lookup: {
                from: 'issued_for_bunito_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'bunito_issue',
              },
            },
            {
              $lookup: {
                from: 'bunito_done_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'bunito_done',
              },
            },
            // Canvas
            {
              $lookup: {
                from: 'issued_for_canvas_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'canvas_issue',
              },
            },
            {
              $lookup: {
                from: 'canvas_done_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'canvas_done',
              },
            },
            // Polishing
            {
              $lookup: {
                from: 'issued_for_polishing_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'polishing_issue',
              },
            },
            {
              $lookup: {
                from: 'polishing_done_details',
                localField: '_id',
                foreignField: 'pressing_details_id',
                as: 'polishing_done',
              },
            },
            {
              $addFields: {
                board_available_sheets: {
                  $add: [
                    { $ifNull: ['$available_details.no_of_sheets', 0] },
                    { $sum: '$cnc_issue.available_details.no_of_sheets' },
                    { $sum: '$cnc_done.available_details.no_of_sheets' },
                    { $sum: '$color_issue.available_details.no_of_sheets' },
                    { $sum: '$color_done.available_details.no_of_sheets' },
                    { $sum: '$bunito_issue.available_details.no_of_sheets' },
                    { $sum: '$bunito_done.available_details.no_of_sheets' },
                    { $sum: '$canvas_issue.available_details.no_of_sheets' },
                    { $sum: '$canvas_done.available_details.no_of_sheets' },
                    { $sum: '$polishing_issue.available_details.no_of_sheets' },
                    { $sum: '$polishing_done.available_details.no_of_sheets' },
                  ],
                },
              },
            },
          ],
          as: 'boards_stock',
        },
      },
      {
        $addFields: {
          total_available_no_of_sheets: {
            $add: [
              { $ifNull: ['$available_details.no_of_sheets', 0] },
              { $sum: '$issue_for_tapping_stock.no_of_sheets' },
              { $sum: '$tapping_done_stock.available_details.no_of_sheets' },
              { $sum: '$issues_for_pressing_stock.available_details.no_of_sheets' },
              { $sum: '$boards_stock.board_available_sheets' },
            ],
          },
        },
      },
    ];

    const result = await grouping_done_items_details_model.aggregate(pipeline);

    const data_result = result?.[0];
    if (!data_result) {
      throw new ApiError('No data found', StatusCodes.NOT_FOUND);
    }

    const response = new ApiResponse(
      StatusCodes.OK,
      'Details Fetched successfully',
      data_result
    );

    return res.status(StatusCodes.OK).json(response);
  }
);

export const fetch_grouping_done_item_stage_sheets_availability = catchAsync(
  async (req, res, next) => {
    const { id } = req.params;

    if (!id || !mongoose.isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.NOT_FOUND);
    }

    const groupingItem = await grouping_done_items_details_model
      .findById(id)
      .select('group_no available_details.no_of_sheets')
      .lean();

    if (!groupingItem) {
      throw new ApiError('No data found', StatusCodes.NOT_FOUND);
    }

    const group_no = groupingItem.group_no;

    const [issue_for_tapping, tapping_done, issue_for_pressing] =
      await Promise.all([
        issue_for_tapping_model.aggregate([
          {
            $match: {
              group_no,
              is_tapping_done: false,
            },
          },
          {
            $group: {
              _id: '$group_no',
              total_no_of_sheets: {
                $sum: '$no_of_sheets',
              },
            },
          },
        ]),
        tapping_done_items_details_model.aggregate([
          {
            $match: {
              group_no,
            },
          },
          {
            $group: {
              _id: '$group_no',
              total_no_of_sheets: {
                $sum: '$available_details.no_of_sheets',
              },
            },
          },
        ]),
        issues_for_pressing_model.aggregate([
          {
            $match: {
              group_no,
            },
          },
          {
            $group: {
              _id: '$group_no',
              total_no_of_sheets: {
                $sum: '$available_details.no_of_sheets',
              },
            },
          },
        ]),
      ]);

    const availability = {
      grouping_available_no_of_sheets:
        groupingItem?.available_details?.no_of_sheets ?? 0,
      tapping_available_no_of_sheets:
        (issue_for_tapping?.[0]?.total_no_of_sheets ?? 0) +
        (tapping_done?.[0]?.total_no_of_sheets ?? 0),
      pressing_available_no_of_sheets:
        issue_for_pressing?.[0]?.total_no_of_sheets ?? 0,
    };

    return res.status(StatusCodes.OK).json(
      new ApiResponse(
        StatusCodes.OK,
        'Stage sheets availability fetched successfully',
        availability
      )
    );
  }
);

export const revert_all_grouping_done = catchAsync(async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const userDetails = req.userDetails;
    if (!id && !mongoose.isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.NOT_FOUND);
    }

    const grouping_done_other_details =
      await grouping_done_details_model.findOne({ _id: id });

    if (!grouping_done_other_details) {
      throw new ApiError('Not data found', 400);
    }

    if (!grouping_done_other_details?.isEditable) {
      throw new ApiError('Cannot revert grouping done', 400);
    }
    const grouping_done_other_details_id = grouping_done_other_details?._id;

    // issue for grouping
    const fetch_issue_for_grouping_details =
      await issues_for_grouping_view_model.aggregate([
        {
          $match: {
            _id: {
              unique_identifier: mongoose.Types.ObjectId.createFromHexString(
                grouping_done_other_details?.issue_for_grouping_unique_identifier?.toString()
              ),
              pallet_number: grouping_done_other_details?.issue_for_grouping_pallet_number,
            },
          },
        },
      ]);

    const fetch_issue_for_grouping_data = fetch_issue_for_grouping_details?.[0];
    if (!fetch_issue_for_grouping_data) {
      throw new ApiError('Issue for grouping data not found', 400);
    }

    const grouping_done_item_details = await grouping_done_items_details_model.find({
      grouping_done_other_details_id: grouping_done_other_details_id
    }).session(session).lean();

    // revert photo details
    if (fetch_issue_for_grouping_data?.item_subcategories_details?.type === sub_category.hybrid) {
      for (let item of grouping_done_item_details) {
        const revert_photo_details = await photoModel.updateOne({
          _id: item?.photo_no_id,
          photo_number: item?.photo_no,
        }, {
          $pull: {
            hybrid_group_no: {
              _id: item?._id,
              group_no: item?.group_no,
            }
          },
          $inc: {
            no_of_sheets: -item?.no_of_sheets,
            available_no_of_sheets: -item?.available_details?.no_of_sheets
          }
        }, { session });

        if (!revert_photo_details.acknowledged) {
          throw new ApiError("Failed to revert group no to photo for hybrid", StatusCodes.BAD_REQUEST)
        }
      }
    }

    const delete_grouping_done_other_details =
      await grouping_done_details_model.findOneAndDelete(
        { _id: grouping_done_other_details_id },
        { session }
      );

    if (!delete_grouping_done_other_details) {
      throw new ApiError('Failed to delete grouping done', 400);
    }

    //delete items
    const deleted_grouping_done_other_details_id =
      delete_grouping_done_other_details?._id;

    const delete_grouping_done_items_details =
      await grouping_done_items_details_model.deleteMany(
        {
          grouping_done_other_details_id:
            deleted_grouping_done_other_details_id,
        },
        { session }
      );

    if (
      !delete_grouping_done_items_details.acknowledged ||
      delete_grouping_done_items_details.deletedCount <= 0
    ) {
      throw new ApiError('Failed to delete grouping done items', 400);
    }

    const unique_identifier =
      grouping_done_other_details?.issue_for_grouping_unique_identifier;
    const pallet_number =
      grouping_done_other_details?.issue_for_grouping_pallet_number;

    const update_issue_for_grouping =
      await issues_for_grouping_model.updateMany(
        {
          unique_identifier: unique_identifier,
          pallet_number: pallet_number,
        },
        {
          $set: {
            is_grouping_done: false,
            updated_by: userDetails?._id,
          },
        },
        { session }
      );

    if (
      !update_issue_for_grouping.acknowledged ||
      update_issue_for_grouping.modifiedCount <= 0
    ) {
      throw new ApiError('Failed to update type issue for grouping', 400);
    }

    await session.commitTransaction();
    const response = new ApiResponse(
      StatusCodes.OK,
      'Grouping Done Revert Successfully'
    );
    return res.status(StatusCodes.OK).json(response);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});

export const group_no_dropdown = catchAsync(async (req, res, next) => {
  const { photo_no_id, thickness } = req.query;

  const matchQuery = {
    is_damaged: false,
  };

  if (photo_no_id) {
    matchQuery.photo_no_id = mongoose.Types.ObjectId.createFromHexString(photo_no_id);
  }

  if (thickness) {
    matchQuery.thickness = { $lte: Number(thickness) };
  }

  const pipeline = [
    { $match: matchQuery },
    // 1. Veneer Stages
    {
      $lookup: {
        from: 'issue_for_tappings',
        let: { group_no: '$group_no' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$group_no', '$$group_no'] },
                  { $eq: ['$is_tapping_done', false] },
                  { $ne: ['$issued_for', item_issued_for.order] },
                ],
              },
            },
          },
        ],
        as: 'issue_for_tapping_stock',
      },
    },
    {
      $lookup: {
        from: 'tapping_done_items_details',
        let: { group_no: '$group_no' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$group_no', '$$group_no'] },
                  { $ne: ['$issued_for', item_issued_for.order] },
                ],
              },
            },
          },
        ],
        as: 'tapping_done_stock',
      },
    },
    {
      $lookup: {
        from: 'issues_for_pressings',
        let: { group_no: '$group_no' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$group_no', '$$group_no'] },
                  { $eq: ['$is_pressing_done', false] },
                  { $ne: ['$issued_for', item_issued_for.order] },
                ],
              },
            },
          },
        ],
        as: 'issues_for_pressing_stock',
      },
    },
    // 2. Board Stages (Linked via pressing_done_details)
    {
      $lookup: {
        from: 'pressing_done_details',
        let: { group_no: '$group_no' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$group_no', '$$group_no'] },
                  { $ne: ['$issued_for', item_issued_for.order] },
                ],
              },
            },
          },
          // CNC
          {
            $lookup: {
              from: 'issued_for_cnc_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'cnc_issue',
            },
          },
          {
            $lookup: {
              from: 'cnc_done_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'cnc_done',
            },
          },
          // Color
          {
            $lookup: {
              from: 'issued_for_color_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'color_issue',
            },
          },
          {
            $lookup: {
              from: 'color_done_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'color_done',
            },
          },
          // Bunito
          {
            $lookup: {
              from: 'issued_for_bunito_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'bunito_issue',
            },
          },
          {
            $lookup: {
              from: 'bunito_done_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'bunito_done',
            },
          },
          // Canvas
          {
            $lookup: {
              from: 'issued_for_canvas_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'canvas_issue',
            },
          },
          {
            $lookup: {
              from: 'canvas_done_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'canvas_done',
            },
          },
          // Polishing
          {
            $lookup: {
              from: 'issued_for_polishing_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'polishing_issue',
            },
          },
          {
            $lookup: {
              from: 'polishing_done_details',
              localField: '_id',
              foreignField: 'pressing_details_id',
              as: 'polishing_done',
            },
          },
          {
            $addFields: {
              board_available_sheets: {
                $add: [
                  { $ifNull: ['$available_details.no_of_sheets', 0] },
                  { $sum: '$cnc_issue.available_details.no_of_sheets' },
                  { $sum: '$cnc_done.available_details.no_of_sheets' },
                  { $sum: '$color_issue.available_details.no_of_sheets' },
                  { $sum: '$color_done.available_details.no_of_sheets' },
                  { $sum: '$bunito_issue.available_details.no_of_sheets' },
                  { $sum: '$bunito_done.available_details.no_of_sheets' },
                  { $sum: '$canvas_issue.available_details.no_of_sheets' },
                  { $sum: '$canvas_done.available_details.no_of_sheets' },
                  { $sum: '$polishing_issue.available_details.no_of_sheets' },
                  { $sum: '$polishing_done.available_details.no_of_sheets' },
                ],
              },
            },
          },
        ],
        as: 'boards_stock',
      },
    },
    {
      $addFields: {
        total_available_no_of_sheets: {
          $add: [
            { $ifNull: ['$available_details.no_of_sheets', 0] },
            { $sum: '$issue_for_tapping_stock.no_of_sheets' },
            { $sum: '$tapping_done_stock.available_details.no_of_sheets' },
            { $sum: '$issues_for_pressing_stock.available_details.no_of_sheets' },
            { $sum: '$boards_stock.board_available_sheets' },
          ],
        },
      },
    },
    {
      $match: {
        total_available_no_of_sheets: { $gt: 0 },
      },
    },
    {
      $project: {
        group_no: 1,
        photo_no: 1,
        photo_no_id: 1,
        thickness: 1,
        total_available_no_of_sheets: 1,
      },
    },
  ];

  const fetch_group_no = await grouping_done_items_details_model.aggregate(pipeline);

  const response = new ApiResponse(
    StatusCodes.OK,
    'Details Fetched successfully',
    fetch_group_no
  );

  return res.status(StatusCodes.OK).json(response);
});

export const fetch_all_grouping_history_details = catchAsync(
  async (req, res, next) => {
    const {
      page = 1,
      limit = 10,
      sortBy = 'updatedAt',
      sort = 'desc',
      search = '',
    } = req.query;
    const {
      string,
      boolean,
      numbers,
      arrayField = [],
    } = req?.body?.searchFields || {};
    const filter = req.body?.filter;

    let search_query = {};
    if (search != '' && req?.body?.searchFields) {
      const search_data = DynamicSearch(
        search,
        boolean,
        numbers,
        string,
        arrayField
      );
      if (search_data?.length == 0) {
        return res.status(404).json({
          statusCode: 404,
          status: false,
          data: {
            data: [],
          },
          message: 'Results Not Found',
        });
      }
      search_query = search_data;
    }

    const filterData = dynamic_filter(filter);

    const match_query = {
      ...filterData,
      ...search_query,
    };

    const aggGroupNoLookup = {
      $lookup: {
        from: 'grouping_done_items_details',
        localField: 'group_no',
        foreignField: 'group_no',
        pipeline: [
          {
            $project: {
              group_no: 1,
              photo_no: 1,
              photo_id: 1,
            },
          },
        ],
        as: 'grouping_done_items_details',
      },
    };
    const aggGroupNoUnwind = {
      $unwind: {
        path: '$grouping_done_items_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    // Aggregation stage

    const aggCreatedByLookup = {
      $lookup: {
        from: 'users',
        localField: 'created_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              user_name: 1,
              user_type: 1,
              dept_name: 1,
              first_name: 1,
              last_name: 1,
              email_id: 1,
              mobile_no: 1,
            },
          },
        ],
        as: 'created_by',
      },
    };
    const aggUpdatedByLookup = {
      $lookup: {
        from: 'users',
        localField: 'updated_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              user_name: 1,
              user_type: 1,
              dept_name: 1,
              first_name: 1,
              last_name: 1,
              email_id: 1,
              mobile_no: 1,
            },
          },
        ],
        as: 'updated_by',
      },
    };
    const aggCreatedByUnwind = {
      $unwind: {
        path: '$created_by',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggUpdatedByUnwind = {
      $unwind: {
        path: '$updated_by',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggOrderRelatedData = [
      {
        $lookup: {
          from: 'orders',
          localField: 'order_id',
          pipeline: [
            {
              $project: {
                order_no: 1,
                owner_name: 1,
                orderDate: 1,
                order_category: 1,
                series_product: 1,
              },
            },
          ],
          foreignField: '_id',
          as: 'order_details',
        },
      },
      {
        $unwind: {
          path: '$order_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $lookup: {
          from: 'series_product_order_item_details',
          localField: 'order_item_id',
          foreignField: '_id',
          pipeline: [
            {
              $project: {
                item_no: 1,
                order_id: 1,
                item_name: 1,
                item_sub_category_name: 1,
                group_no: 1,
                photo_number: 1,
              },
            },
          ],
          as: 'series_product_order_item_details',
        },
      },
      {
        $unwind: {
          path: '$series_product_order_item_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $lookup: {
          from: 'decorative_order_item_details',
          localField: 'order_item_id',
          pipeline: [
            {
              $project: {
                item_no: 1,
                order_id: 1,
                item_name: 1,
                item_sub_category_name: 1,
                group_no: 1,
                photo_number: 1,
              },
            },
          ],
          foreignField: '_id',
          as: 'decorative_order_item_details',
        },
      },
      {
        $unwind: {
          path: '$decorative_order_item_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $lookup: {
          from: 'raw_order_item_details',
          localField: 'order_item_id',
          pipeline: [
            {
              $project: {
                item_no: 1,
                order_id: 1,
                item_name: 1,
                item_sub_category_name: 1,
                group_no: 1,
                photo_number: 1,
              },
            },
          ],
          foreignField: '_id',
          as: 'raw_order_item_details',
        },
      },
      {
        $unwind: {
          path: '$raw_order_item_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $addFields: {
          order_item_details: {
            $switch: {
              branches: [
                {
                  case: {
                    $ne: [{ $type: '$decorative_order_item_details' }, 'missing'],
                  },
                  then: '$decorative_order_item_details',
                },
                {
                  case: {
                    $ne: [{ $type: '$series_product_order_item_details' }, 'missing'],
                  },
                  then: '$series_product_order_item_details',
                },
                {
                  case: {
                    $ne: [{ $type: '$raw_order_item_details' }, 'missing'],
                  },
                  then: '$raw_order_item_details',
                },
              ],
              default: null,
            },
          },
        },
      },
    ];
    const aggMatch = {
      $match: {
        ...match_query,
      },
    };
    const aggSort = {
      $sort: {
        [sortBy]: sort === 'desc' ? -1 : 1,
      },
    };
    const aggSkip = {
      $skip: (parseInt(page) - 1) * parseInt(limit),
    };
    const aggLimit = {
      $limit: parseInt(limit),
    };

    const listAggregate = [
      aggGroupNoLookup,
      aggGroupNoUnwind,
      aggCreatedByLookup,
      aggCreatedByUnwind,
      aggUpdatedByLookup,
      aggUpdatedByUnwind,
      ...aggOrderRelatedData,
      aggMatch,
      aggSort,
      aggSkip,
      aggLimit,
    ]; // aggregation pipiline

    const grouping_history =
      await grouping_done_history_model.aggregate(listAggregate);

    const aggCount = {
      $count: 'totalCount',
    }; // count aggregation stage

    const totalAggregate = [
      aggCreatedByLookup,
      aggCreatedByUnwind,
      aggUpdatedByLookup,
      aggUpdatedByUnwind,
      ...aggOrderRelatedData,
      aggMatch,
      aggCount,
    ]; // total aggregation pipiline

    const totalDocument =
      await grouping_done_history_model.aggregate(totalAggregate);

    const totalPages = Math.ceil((totalDocument?.[0]?.totalCount || 0) / limit);

    const response = new ApiResponse(
      200,
      'Grouping History Data Fetched Successfully',
      {
        data: grouping_history,
        totalPages: totalPages,
      }
    );
    return res.status(200).json(response);
  }
);

//Damaged
export const fetch_all_damaged_grouping_done_items = catchAsync(
  async (req, res, next) => {
    const {
      page = 1,
      sortBy = 'updatedAt',
      sort = 'desc',
      limit = 10,
      search = '',
    } = req.query;
    const {
      string,
      boolean,
      numbers,
      arrayField = [],
    } = req.body?.searchFields || {};

    const filter = req.body?.filter;

    let search_query = {};
    if (search != '' && req?.body?.searchFields) {
      const search_data = DynamicSearch(
        search,
        boolean,
        numbers,
        string,
        arrayField
      );
      if (search_data?.length == 0) {
        return res.status(404).json({
          statusCode: 404,
          status: false,
          data: {
            data: [],
          },
          message: 'Results Not Found',
        });
      }
      search_query = search_data;
    }

    const filterData = dynamic_filter(filter);

    const match_query = {
      ...search_query,
      ...filterData,
    };
    const aggLookupOtherDetails = {
      $lookup: {
        from: 'grouping_done_details',
        localField: 'grouping_done_other_details_id',
        foreignField: '_id',
        as: 'grouping_done_other_details',
      },
    };
    const aggCreatedUserDetails = {
      $lookup: {
        from: 'users',
        localField: 'created_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              first_name: 1,
              last_name: 1,
              user_name: 1,
              user_type: 1,
              email_id: 1,
            },
          },
        ],
        as: 'created_user_details',
      },
    };
    const aggUpdatedUserDetails = {
      $lookup: {
        from: 'users',
        localField: 'updated_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              first_name: 1,
              last_name: 1,
              user_name: 1,
              user_type: 1,
              email_id: 1,
            },
          },
        ],
        as: 'updated_user_details',
      },
    };
    const aggMatch = {
      $match: {
        ...match_query,
      },
    };
    const aggUnwindOtherDetails = {
      $unwind: {
        path: '$grouping_done_other_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggUnwindCreatedUser = {
      $unwind: {
        path: '$created_user_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggUnwindUpdatedUser = {
      $unwind: {
        path: '$updated_user_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggSort = {
      $sort: {
        [sortBy]: sort === 'desc' ? -1 : 1,
      },
    };
    const aggSkip = {
      $skip: (parseInt(page) - 1) * parseInt(limit),
    };
    const aggLimit = {
      $limit: parseInt(limit),
    };

    const damageListStages = [
      groupingDamageSourceMatch,
      groupingDamageUnwindEntries,
      groupingDamageRowMatch,
      groupingDamageFlattenFields,
      groupingDamageSetListId,
      groupingDamageProjectCleanup,
    ];

    const list_aggregate = [
      ...damageListStages,
      aggLookupOtherDetails,
      aggUnwindOtherDetails,
      aggCreatedUserDetails,
      aggUpdatedUserDetails,
      aggUnwindCreatedUser,
      aggUnwindUpdatedUser,
      aggMatch,
      aggSort,
      aggSkip,
      aggLimit,
    ];

    const result =
      await grouping_done_items_details_model.aggregate(list_aggregate);

    const aggCount = {
      $count: 'totalCount',
    };

    const count_total_docs = [
      ...damageListStages,
      aggLookupOtherDetails,
      aggUnwindOtherDetails,
      aggCreatedUserDetails,
      aggUpdatedUserDetails,
      aggUnwindCreatedUser,
      aggUnwindUpdatedUser,
      aggMatch,
      aggCount,
    ];

    const total_docs =
      await grouping_done_items_details_model.aggregate(count_total_docs);

    const totalPages = Math.ceil((total_docs[0]?.totalCount || 0) / limit);

    const response = new ApiResponse(200, 'Data Fetched Successfully', {
      data: result,
      totalPages: totalPages,
    });
    return res.status(200).json(response);
  }
);

export const add_grouping_done_damaged = catchAsync(async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const { issued_date } = req.body;
    const userDetails = req.userDetails;
    if (!id && !mongoose.isValidObjectId(id)) {
      throw new ApiError('Invalid ID', StatusCodes.NOT_FOUND);
    }

    const grouping_done_item_details = await grouping_done_items_details_model
      .findOne({ _id: id })
      .lean();

    if (!grouping_done_item_details) {
      throw new ApiError('Not data found', 400);
    }
    const damageSheets = Number(req.body?.no_of_sheets);
    if (
      !Number.isFinite(damageSheets) ||
      damageSheets <= 0 ||
      !Number.isInteger(damageSheets)
    ) {
      throw new ApiError('Invalid damage sheet quantity', StatusCodes.BAD_REQUEST);
    }
    const available =
      grouping_done_item_details?.available_details?.no_of_sheets ?? 0;
    if (damageSheets > available) {
      throw new ApiError(
        'Damage quantity cannot exceed available sheets on this line',
        StatusCodes.BAD_REQUEST
      );
    }

    if (grouping_done_item_details?.is_damaged) {
      throw new ApiError(
        'This line is marked as damaged. Revert the existing damage before adding more.',
        StatusCodes.BAD_REQUEST
      );
    }

    const available_details = grouping_done_item_details?.available_details ?? {};
    const damage_sqm = Number(
      (
        grouping_done_item_details.length *
        grouping_done_item_details.width *
        damageSheets
      ).toFixed(3)
    );
    const available_sqm = available_details?.sqm ?? 0;
    const damage_amount =
      available_sqm > 0
        ? Number(
            ((damage_sqm / available_sqm) * (available_details?.amount ?? 0)).toFixed(
              2
            )
          )
        : 0;

    const grouping_done_item_id = grouping_done_item_details?._id;
    const damage_entry = {
      no_of_sheets: damageSheets,
      sqm: damage_sqm,
      amount: damage_amount,
      issued_date,
      created_by: userDetails?._id,
      updated_by: userDetails?._id,
    };

    const update_grouping_done_damaged =
      await grouping_done_items_details_model.updateOne(
        { _id: grouping_done_item_id, is_damaged: false },
        {
          $push: { damage_entries: damage_entry },
          $set: {
            updated_by: userDetails?._id,
            issued_date,
          },
          $inc: {
            'available_details.no_of_sheets': -damageSheets,
            'available_details.sqm': -damage_sqm,
            'available_details.amount': -damage_amount,
          },
        },
        { runValidators: true, session }
      );

    if (update_grouping_done_damaged.matchedCount <= 0) {
      throw new ApiError('Failed to find grouping done', 400);
    }
    if (
      !update_grouping_done_damaged.acknowledged ||
      update_grouping_done_damaged.modifiedCount <= 0
    ) {
      throw new ApiError('Failed to update grouping done to damaged', 400);
    }

    const grouping_done_other_details_id =
      grouping_done_item_details?.grouping_done_other_details_id;
    const update_grouping_done_other_details =
      await grouping_done_details_model.updateOne(
        {
          _id: grouping_done_other_details_id,
        },
        {
          $set: {
            isEditable: false,
            updated_by: userDetails?._id,
            issued_date: issued_date,
          },
        },
        { session }
      );

    if (update_grouping_done_other_details.matchedCount <= 0) {
      throw new ApiError('Failed to find grouping done other details', 400);
    }
    if (
      !update_grouping_done_other_details.acknowledged ||
      update_grouping_done_other_details.modifiedCount <= 0
    ) {
      throw new ApiError('Failed to update grouping done other details', 400);
    }
    const response = new ApiResponse(
      StatusCodes.OK,
      'Add to damaged successfully',
      { grouping_done_item_id }
    );

    await session.commitTransaction();
    return res.status(StatusCodes.OK).json(response);
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
});

export const revert_grouping_done_damaged = catchAsync(
  async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const { id } = req.params;
      const userDetails = req.userDetails;
      if (!id && !mongoose.isValidObjectId(id)) {
        throw new ApiError('Invalid ID', StatusCodes.NOT_FOUND);
      }

      const entryObjectId = mongoose.Types.ObjectId.createFromHexString(id);

      const parent_with_entry = await grouping_done_items_details_model
        .findOne({
          'damage_entries._id': entryObjectId,
        })
        .session(session)
        .lean();

      let revert_result;
      let grouping_done_other_details_id;
      let source_grouping_item_id;

      if (parent_with_entry) {
        const damage_entry = parent_with_entry.damage_entries?.find(
          (entry) => String(entry?._id) === String(entryObjectId)
        );

        if (!damage_entry) {
          throw new ApiError('Damage entry not found', StatusCodes.NOT_FOUND);
        }

        source_grouping_item_id = parent_with_entry._id;
        grouping_done_other_details_id =
          parent_with_entry.grouping_done_other_details_id;

        revert_result = await grouping_done_items_details_model.updateOne(
          { _id: source_grouping_item_id },
          {
            $pull: { damage_entries: { _id: entryObjectId } },
            $set: {
              updated_by: userDetails?._id,
            },
            $inc: {
              'available_details.no_of_sheets': damage_entry.no_of_sheets,
              'available_details.sqm': damage_entry.sqm,
              'available_details.amount': damage_entry.amount,
            },
          },
          { session }
        );

        if (revert_result.matchedCount <= 0) {
          throw new ApiError('Failed to find grouping done', 400);
        }
        if (!revert_result.acknowledged || revert_result.modifiedCount <= 0) {
          throw new ApiError('Failed to revert damage entry', 400);
        }
      } else {
        const grouping_done_item_details =
          await grouping_done_items_details_model
            .findOne({
              _id: id,
              is_damaged: true,
            })
            .session(session)
            .lean();

        if (!grouping_done_item_details) {
          const clone_row = await grouping_done_items_details_model
            .findOne({
              _id: id,
              is_damaged: true,
              damaged_from_item_id: { $ne: null },
            })
            .session(session)
            .lean();

          if (clone_row) {
            const parent_item_id = clone_row.damaged_from_item_id;
            const restore_sheets =
              clone_row?.available_details?.no_of_sheets ?? 0;
            const restore_sqm = clone_row?.available_details?.sqm ?? 0;
            const restore_amount = clone_row?.available_details?.amount ?? 0;

            revert_result = await grouping_done_items_details_model.updateOne(
              { _id: parent_item_id, is_damaged: false },
              {
                $set: { updated_by: userDetails?._id },
                $inc: {
                  'available_details.no_of_sheets': restore_sheets,
                  'available_details.sqm': restore_sqm,
                  'available_details.amount': restore_amount,
                },
              },
              { session }
            );

            await grouping_done_items_details_model.deleteOne(
              { _id: clone_row._id, is_damaged: true },
              { session }
            );

            grouping_done_other_details_id =
              clone_row.grouping_done_other_details_id;
            source_grouping_item_id = parent_item_id;
          } else {
            throw new ApiError('Not data found', 400);
          }
        } else {
          source_grouping_item_id = grouping_done_item_details._id;
          grouping_done_other_details_id =
            grouping_done_item_details.grouping_done_other_details_id;

          revert_result = await grouping_done_items_details_model.updateOne(
            { _id: source_grouping_item_id, is_damaged: true },
            {
              $set: {
                is_damaged: false,
                updated_by: userDetails?._id,
              },
            },
            { runValidators: true, session }
          );

          if (revert_result.matchedCount <= 0) {
            throw new ApiError('Failed to find grouping done', 400);
          }
          if (!revert_result.acknowledged || revert_result.modifiedCount <= 0) {
            throw new ApiError('Failed to update grouping done to damaged', 400);
          }
        }
      }

      const isGroupingDoneOtherDetailsEditable =
        await grouping_done_items_details_model
          .find({
            _id: { $ne: source_grouping_item_id },
            grouping_done_other_details_id: grouping_done_other_details_id,
            $expr: {
              $ne: ['$no_of_sheets', '$available_details.no_of_sheets'],
            },
          })
          .session(session)
          .lean();

      if (
        isGroupingDoneOtherDetailsEditable &&
        isGroupingDoneOtherDetailsEditable?.length <= 0
      ) {
        const update_grouping_done_other_details =
          await grouping_done_details_model.updateOne(
            {
              _id: grouping_done_other_details_id,
            },
            {
              $set: {
                isEditable: true,
                updated_by: userDetails?._id,
              },
            }
          );

        if (update_grouping_done_other_details.matchedCount <= 0) {
          throw new ApiError('Failed to find grouping done other details', 400);
        }
        if (
          !update_grouping_done_other_details.acknowledged ||
          update_grouping_done_other_details.modifiedCount <= 0
        ) {
          throw new ApiError(
            'Failed to update grouping done other details',
            400
          );
        }
      }

      const response = new ApiResponse(
        StatusCodes.OK,
        'Revert Damaged successfully',
        revert_result
      );

      await session.commitTransaction();
      return res.status(StatusCodes.OK).json(response);
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      await session.endSession();
    }
  }
);

//re-create grouping
export const recreate_grouping_done_items = catchAsync(
  async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      const { id } = req.params;
      const userDetails = req.userDetails;
      if (!id && !mongoose.isValidObjectId(id)) {
        throw new ApiError('Invalid ID', StatusCodes.NOT_FOUND);
      }

      const { items_details } = req.body;

      if (!items_details) {
        throw new ApiError(`Please provide ${i} details`, 400);
      }
      if (!Array.isArray(items_details)) {
        throw new ApiError('items_details must be array', 400);
      }
      if (items_details?.length < 0) {
        throw new ApiError('Atleast one items is required', 400);
      }

      const grouping_done_other_details =
        await grouping_done_items_details_model.findOne({ _id: id });
      if (!grouping_done_other_details) {
        throw new ApiError('Not data found', 400);
      }
      if (
        grouping_done_other_details?.no_of_sheets !==
        grouping_done_other_details?.available_details?.no_of_sheets
      ) {
        throw new ApiError(
          `Cannot recreate because some of item sheets already issued`,
          400
        );
      }

      // item details
      const add_other_details_id =
        grouping_done_other_details?.grouping_done_other_details_id;
      const items_details_data = items_details?.map((item, index) => {
        item.grouping_done_other_details_id = add_other_details_id;
        item.created_by = userDetails?._id;
        item.updated_by = userDetails?._id;
        return item;
      });
      const add_items_details_data =
        await grouping_done_items_details_model.insertMany(items_details_data, {
          session,
        });
      if (add_items_details_data?.length <= 0) {
        throw new ApiError('Failed to add Items details', 400);
      }

      // delete grouping done id
      const delete_grouping_done_item =
        await grouping_done_items_details_model.deleteOne(
          { _id: grouping_done_other_details?._id },
          { session }
        );

      if (
        !delete_grouping_done_item.acknowledged ||
        delete_grouping_done_item.deletedCount <= 0
      ) {
        throw new ApiError('Failed to delete grouping done item', 400);
      }

      await session.commitTransaction();
      const response = new ApiResponse(
        201,
        'Recreate Grouping Done Successfully',
        {
          items_details: add_items_details_data,
        }
      );

      return res.status(201).json(response);
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      await session.endSession();
    }
  }
);

//group no dropdown for photo master
export const group_no_dropdown_for_photo_master = catchAsync(
  async (req, res, next) => {
    const { group_no } = req.query;

    const matchQuery = {
      is_damaged: false,
    };
    if (group_no) {
      matchQuery.$or = [{ photo_no: null }, { group_no: group_no }];
    } else {
      (matchQuery.photo_no = null), (matchQuery.photo_no_id = null);
    }

    const fetch_group_no = await grouping_done_items_details_model.find(
      {
        ...matchQuery,
      },
      {
        group_no: 1,
        photo_no: 1,
        photo_no_id: 1,
      }
    );
    const response = new ApiResponse(
      StatusCodes.OK,
      'Details Fetched successfully',
      fetch_group_no
    );

    return res.status(StatusCodes.OK).json(response);
  }
);

export const group_no_dropdown_for_hybrid_photo_master = catchAsync(
  async (req, res, next) => {
    const { photo_no_id, hybrid_group } = req.body;

    const matchQuery = {
      is_damaged: false,

    };

    const match_hybrid = {
      "item_subcategories_details.type": sub_category.hybrid,
      $or: [
        { photo_no_id: null },
      ]
    }
    if (Array.isArray(hybrid_group) && hybrid_group.length > 0) {
      match_hybrid.$or.push({ _id: { $in: hybrid_group?.map((e) => mongoose.Types.ObjectId.createFromHexString(e)) } });
    }
    if (photo_no_id) {
      match_hybrid.$or.push({ photo_no_id: photo_no_id });
    }

    const fetch_group_no = await grouping_done_items_details_model.aggregate([
      {
        $match: {
          ...matchQuery,
        }
      },
      {
        $lookup: {
          from: "item_subcategories",
          localField: "item_sub_category_id",
          foreignField: "_id",
          pipeline: [
            {
              $project: {
                name: 1,
                type: 1
              }
            }
          ],
          as: "item_subcategories_details"
        }
      },
      {
        $match: {
          ...match_hybrid
        }
      },
      {
        $project: {
          group_no: 1,
          photo_no: 1,
          photo_no_id: 1,
          available_details: 1,
          no_of_sheets: 1,
          // item_subcategories_details: 1
        }
      }
    ]);
    const response = new ApiResponse(
      StatusCodes.OK,
      'Details Fetched successfully',
      fetch_group_no
    );

    return res.status(StatusCodes.OK).json(response);
  }
);

export const download_excel_factory_grouping_done = catchAsync(
  async (req, res, next) => {
    const {
      page = 1,
      sortBy = 'updatedAt',
      sort = 'desc',
      limit = 10,
      search = '',
    } = req.query;
    const {
      string,
      boolean,
      numbers,
      arrayField = [],
    } = req.body?.searchFields || {};

    const filter = req.body?.filter;

    let search_query = {};
    if (search != '' && req?.body?.searchFields) {
      const search_data = DynamicSearch(
        search,
        boolean,
        numbers,
        string,
        arrayField
      );
      if (search_data?.length == 0) {
        return res.status(404).json({
          statusCode: 404,
          status: false,
          data: {
            data: [],
          },
          message: 'Results Not Found',
        });
      }
      search_query = search_data;
    }

    const filterData = dynamic_filter(filter);

    const match_common_query = {
      $match: {
        is_damaged: false,
        'available_details.no_of_sheets': { $gt: 0 },
      },
    };

    const match_query = {
      ...search_query,
      ...filterData,
    };

    const aggLookupOtherDetails = {
      $lookup: {
        from: 'grouping_done_details',
        localField: 'grouping_done_other_details_id',
        foreignField: '_id',
        as: 'grouping_done_other_details',
      },
    };
    const aggCreatedUserDetails = {
      $lookup: {
        from: 'users',
        localField: 'created_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              first_name: 1,
              last_name: 1,
              user_name: 1,
              user_type: 1,
              email_id: 1,
            },
          },
        ],
        as: 'created_user_details',
      },
    };

    const aggUpdatedUserDetails = {
      $lookup: {
        from: 'users',
        localField: 'updated_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              first_name: 1,
              last_name: 1,
              user_name: 1,
              user_type: 1,
              email_id: 1,
            },
          },
        ],
        as: 'updated_user_details',
      },
    };
    const aggMatch = {
      $match: {
        ...match_query,
      },
    };
    const aggUnwindOtherDetails = {
      $unwind: {
        path: '$grouping_done_other_details',
        preserveNullAndEmptyArrays: true,
      },
    };

    const aggUnwindCreatedUser = {
      $unwind: {
        path: '$created_user_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggUnwindUpdatedUser = {
      $unwind: {
        path: '$updated_user_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggSort = {
      $sort: {
        [sortBy]: sort === 'desc' ? -1 : 1,
      },
    };

    const aggSkip = {
      $skip: (parseInt(page) - 1) * parseInt(limit),
    };

    const aggLimit = {
      $limit: parseInt(limit),
    };

    const list_aggregate = [
      match_common_query,
      aggLookupOtherDetails,
      aggUnwindOtherDetails,
      aggCreatedUserDetails,
      aggUpdatedUserDetails,
      aggUnwindCreatedUser,
      aggUnwindUpdatedUser,
      aggMatch,
      aggSort,
      aggSkip,
      aggLimit,
    ];

    const result =
      await grouping_done_items_details_model.aggregate(list_aggregate);
    await createFactoryGroupingDoneExcel(result, req, res);

    // const aggCount = {
    //   $count: 'totalCount',
    // };

    // const count_total_docs = [
    //   match_common_query,
    //   aggLookupOtherDetails,
    //   aggUnwindOtherDetails,
    //   aggCreatedUserDetails,
    //   aggUpdatedUserDetails,
    //   aggUnwindCreatedUser,
    //   aggUnwindUpdatedUser,
    //   aggMatch,
    //   aggCount,
    // ];

    // const total_docs =
    //   await grouping_done_items_details_model.aggregate(count_total_docs);

    // const totalPages = Math.ceil((total_docs[0]?.totalCount || 0) / limit);

    // const response = new ApiResponse(200, 'Data Fetched Successfully', {
    //   data: result,
    //   totalPages: totalPages,
    // });
    // return res.status(200).json(response);
  }
);

export const download_excel_factory_grouping_damage = catchAsync(
  async (req, res, next) => {
    const {
      page = 1,
      sortBy = 'updatedAt',
      sort = 'desc',
      limit = 10,
      search = '',
    } = req.query;
    const {
      string,
      boolean,
      numbers,
      arrayField = [],
    } = req.body?.searchFields || {};

    const filter = req.body?.filter;

    let search_query = {};
    if (search != '' && req?.body?.searchFields) {
      const search_data = DynamicSearch(
        search,
        boolean,
        numbers,
        string,
        arrayField
      );
      if (search_data?.length == 0) {
        return res.status(404).json({
          statusCode: 404,
          status: false,
          data: {
            data: [],
          },
          message: 'Results Not Found',
        });
      }
      search_query = search_data;
    }

    const filterData = dynamic_filter(filter);

    const match_query = {
      ...search_query,
      ...filterData,
    };
    const aggLookupOtherDetails = {
      $lookup: {
        from: 'grouping_done_details',
        localField: 'grouping_done_other_details_id',
        foreignField: '_id',
        as: 'grouping_done_other_details',
      },
    };
    const aggCreatedUserDetails = {
      $lookup: {
        from: 'users',
        localField: 'created_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              first_name: 1,
              last_name: 1,
              user_name: 1,
              user_type: 1,
              email_id: 1,
            },
          },
        ],
        as: 'created_user_details',
      },
    };
    const aggUpdatedUserDetails = {
      $lookup: {
        from: 'users',
        localField: 'updated_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              first_name: 1,
              last_name: 1,
              user_name: 1,
              user_type: 1,
              email_id: 1,
            },
          },
        ],
        as: 'updated_user_details',
      },
    };
    const aggMatch = {
      $match: {
        ...match_query,
      },
    };
    const aggUnwindOtherDetails = {
      $unwind: {
        path: '$grouping_done_other_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggUnwindCreatedUser = {
      $unwind: {
        path: '$created_user_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggUnwindUpdatedUser = {
      $unwind: {
        path: '$updated_user_details',
        preserveNullAndEmptyArrays: true,
      },
    };

    const damageListStages = [
      groupingDamageSourceMatch,
      groupingDamageUnwindEntries,
      groupingDamageRowMatch,
      groupingDamageFlattenFields,
      groupingDamageSetListId,
      groupingDamageProjectCleanup,
    ];

    const list_aggregate = [
      ...damageListStages,
      aggLookupOtherDetails,
      aggUnwindOtherDetails,
      aggCreatedUserDetails,
      aggUpdatedUserDetails,
      aggUnwindCreatedUser,
      aggUnwindUpdatedUser,
      aggMatch,
    ];

    const result =
      await grouping_done_items_details_model.aggregate(list_aggregate);

    await createFactoryGroupingDamageExcel(result, req, res);

    // const aggCount = {
    //   $count: 'totalCount',
    // };

    // const count_total_docs = [
    //   match_common_query,
    //   aggLookupOtherDetails,
    //   aggUnwindOtherDetails,
    //   aggCreatedUserDetails,
    //   aggUpdatedUserDetails,
    //   aggUnwindCreatedUser,
    //   aggUnwindUpdatedUser,
    //   aggMatch,
    //   aggCount,
    // ];

    // const total_docs =
    //   await grouping_done_items_details_model.aggregate(count_total_docs);

    // const totalPages = Math.ceil((total_docs[0]?.totalCount || 0) / limit);

    // const response = new ApiResponse(200, 'Data Fetched Successfully', {
    //   data: result,
    //   totalPages: totalPages,
    // });
    // return res.status(200).json(response);
  }
);

export const download_excel_factory_grouping_history = catchAsync(
  async (req, res, next) => {
    const {
      page = 1,
      limit = 10,
      sortBy = 'updatedAt',
      sort = 'desc',
      search = '',
    } = req.query;
    const {
      string,
      boolean,
      numbers,
      arrayField = [],
    } = req?.body?.searchFields || {};
    const filter = req.body?.filter;

    let search_query = {};
    if (search != '' && req?.body?.searchFields) {
      const search_data = DynamicSearch(
        search,
        boolean,
        numbers,
        string,
        arrayField
      );
      if (search_data?.length == 0) {
        return res.status(404).json({
          statusCode: 404,
          status: false,
          data: {
            data: [],
          },
          message: 'Results Not Found',
        });
      }
      search_query = search_data;
    }

    const filterData = dynamic_filter(filter);

    const match_query = {
      ...filterData,
      ...search_query,
    };

    const aggGroupNoLookup = {
      $lookup: {
        from: 'grouping_done_items_details',
        localField: 'group_no',
        foreignField: 'group_no',
        pipeline: [
          {
            $project: {
              group_no: 1,
              photo_no: 1,
              photo_id: 1,
            },
          },
        ],
        as: 'grouping_done_items_details',
      },
    };
    const aggGroupNoUnwind = {
      $unwind: {
        path: '$grouping_done_items_details',
        preserveNullAndEmptyArrays: true,
      },
    };
    // Aggregation stage

    const aggCreatedByLookup = {
      $lookup: {
        from: 'users',
        localField: 'created_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              user_name: 1,
              user_type: 1,
              dept_name: 1,
              first_name: 1,
              last_name: 1,
              email_id: 1,
              mobile_no: 1,
            },
          },
        ],
        as: 'created_by',
      },
    };
    const aggUpdatedByLookup = {
      $lookup: {
        from: 'users',
        localField: 'updated_by',
        foreignField: '_id',
        pipeline: [
          {
            $project: {
              user_name: 1,
              user_type: 1,
              dept_name: 1,
              first_name: 1,
              last_name: 1,
              email_id: 1,
              mobile_no: 1,
            },
          },
        ],
        as: 'updated_by',
      },
    };
    const aggCreatedByUnwind = {
      $unwind: {
        path: '$created_by',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggUpdatedByUnwind = {
      $unwind: {
        path: '$updated_by',
        preserveNullAndEmptyArrays: true,
      },
    };
    const aggOrderRelatedData = [
      {
        $lookup: {
          from: 'orders',
          localField: 'order_id',
          pipeline: [
            {
              $project: {
                order_no: 1,
                owner_name: 1,
                orderDate: 1,
                order_category: 1,
                series_product: 1,
              },
            },
          ],
          foreignField: '_id',
          as: 'order_details',
        },
      },
      {
        $unwind: {
          path: '$order_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $lookup: {
          from: 'series_product_order_item_details',
          localField: 'order_item_id',
          foreignField: '_id',
          pipeline: [
            {
              $project: {
                item_no: 1,
                order_id: 1,
                item_name: 1,
                item_sub_category_name: 1,
                group_no: 1,
                photo_number: 1,
              },
            },
          ],
          as: 'series_product_order_item_details',
        },
      },
      {
        $unwind: {
          path: '$series_product_order_item_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $lookup: {
          from: 'decorative_order_item_details',
          localField: 'order_item_id',
          pipeline: [
            {
              $project: {
                item_no: 1,
                order_id: 1,
                item_name: 1,
                item_sub_category_name: 1,
                group_no: 1,
                photo_number: 1,
              },
            },
          ],
          foreignField: '_id',
          as: 'decorative_order_item_details',
        },
      },
      {
        $unwind: {
          path: '$decorative_order_item_details',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $addFields: {
          order_item_details: {
            $cond: {
              if: {
                $ne: [{ $type: '$decorative_order_item_details' }, 'missing'],
              },
              then: '$decorative_order_item_details',
              else: '$series_product_order_item_details',
            },
          },
        },
      },
    ];
    const aggMatch = {
      $match: {
        ...match_query,
      },
    };
    const aggSort = {
      $sort: {
        [sortBy]: sort === 'desc' ? -1 : 1,
      },
    };
    const aggSkip = {
      $skip: (parseInt(page) - 1) * parseInt(limit),
    };
    const aggLimit = {
      $limit: parseInt(limit),
    };

    const listAggregate = [
      aggGroupNoLookup,
      aggGroupNoUnwind,
      aggCreatedByLookup,
      aggCreatedByUnwind,
      aggUpdatedByLookup,
      aggUpdatedByUnwind,
      ...aggOrderRelatedData,
      aggMatch,
      aggSort,
      aggSkip,
      aggLimit,
    ]; // aggregation pipiline

    const grouping_history =
      await grouping_done_history_model.aggregate(listAggregate);
    await createFactoryGroupingHistoryExcel(grouping_history, req, res);

    // const aggCount = {
    //   $count: 'totalCount',
    // }; // count aggregation stage

    // const totalAggregate = [
    //   aggCreatedByLookup,
    //   aggCreatedByUnwind,
    //   aggUpdatedByLookup,
    //   aggUpdatedByUnwind,
    //   ...aggOrderRelatedData,
    //   aggMatch,
    //   aggCount,
    // ]; // total aggregation pipiline

    // const totalDocument =
    //   await grouping_done_history_model.aggregate(totalAggregate);

    // const totalPages = Math.ceil((totalDocument?.[0]?.totalCount || 0) / limit);

    // const response = new ApiResponse(
    //   200,
    //   'Grouping History Data Fetched Successfully',
    //   {
    //     data: grouping_history,
    //     totalPages: totalPages,
    //   }
    // );
    // return res.status(200).json(response);
  }
);

export const fetch_issue_breakdown = catchAsync(async (req, res, next) => {
  const { id } = req.params;

  const result = await getIssueBreakdownForItem({
    itemModel: grouping_done_items_details_model,
    itemId: id,
    historyModel: grouping_done_history_model,
    historyMatchField: 'grouping_done_item_id',
  });

  return res.status(StatusCodes.OK).json(
    new ApiResponse(StatusCodes.OK, 'Issue breakdown fetched', result)
  );
});
